// SERVER-ONLY promo fulfillment. Ported from scripts/promo-orchestrator.mjs so it
// runs inside a Vercel cron route. Each purchase runs four cross-chain steps,
// idempotently, with per-step results persisted in Neon (see db.js).
//
//   1. BSC      swap the purchase's USDT buyback -> VTRU (PancakeSwap V3)
//   2. Vitruveo send an equal count of native VTRU into the VIBE pool
//   3. Vitruveo issue `units` of VIBE to the buyer
//   4. Vitruveo mint `nftCount` AI Wars shards to the buyer (tier 1 then tier 2)
//
// Never import this from a client component: it reads private keys from env.

import { ethers } from "ethers";
import config from "@/app/config/vtru-contracts.json";
import { ensureSchema, getPurchase, upsertPurchase, saveStep, getCursor, setCursor } from "@/lib/promo/db";

const USDT = "0x55d398326f99059fF775485246999027B3197955";
const VTRU_BSC = config.bsc.VTRU;
const VIBE = config.mainnet.VIBE;
const AIWARS_NFT = process.env.AIWARS_NFT_ADDRESS || "0x269879505D6313Dde37b481C5F4124669638BF91";

const SWAP_ROUTER = "0x13f4EA83D0bd40E75C8222255bc855a974568Dd4";
const QUOTER = "0xB048Bbc1Ee6b733FFfCFb9e9CeF7375518e25997";
const POOL_FEE = 2500;

const SLIPPAGE_BPS = BigInt(process.env.BUYBACK_SLIPPAGE_BPS || 100);
const CONFIRMATIONS = Number(process.env.PROMO_CONFIRMATIONS || 3);
const MAX_BLOCK_RANGE = Number(process.env.PROMO_MAX_BLOCK_RANGE || 5000);
const MAX_PURCHASES_PER_RUN = Number(process.env.PROMO_BATCH || 3);

const PROMO_EVENT_ABI = [
  "event Purchased(uint256 indexed purchaseId, address indexed buyer, uint256 units, uint256 cost, uint256 buyback, uint256 opsAmount, uint256 treasuryAmount, uint256 nftCount)",
];
const ERC20_ABI = [
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address,address) view returns (uint256)",
  "function approve(address,uint256) returns (bool)",
];
const QUOTER_ABI = [
  "function quoteExactInputSingle((address tokenIn,address tokenOut,uint256 amountIn,uint24 fee,uint160 sqrtPriceLimitX96)) returns (uint256 amountOut,uint160,uint32,uint256)",
];
const ROUTER_ABI = [
  "function exactInputSingle((address tokenIn,address tokenOut,uint24 fee,address recipient,uint256 amountIn,uint256 amountOutMinimum,uint160 sqrtPriceLimitX96)) payable returns (uint256)",
];
const VIBE_ABI = ["function issueVibeNFTBatch(address[] accounts, uint256[] amounts)"];
const NFT_ABI = [
  "function mintBatch(address[] to, uint8[] tiers)",
  "function tierMinted() view returns (uint32[5])",
  "function tierSupply(uint8) view returns (uint256)",
];

const REQUIRED = ["PROMO_SALE_ADDRESS", "BUYBACK_PRIVATE_KEY", "STORAGE_PRIVATE_KEY", "GRANTER_PRIVATE_KEY", "AIWARS_PRIVATE_KEY", "DATABASE_URL"];

function wiring() {
  const missing = REQUIRED.filter((k) => !process.env[k]);
  if (missing.length) throw new Error("Missing required env: " + missing.join(", "));
  const bsc = new ethers.JsonRpcProvider(process.env.BSC_RPC_URL || "https://bsc-dataseed1.binance.org");
  const vit = new ethers.JsonRpcProvider(process.env.VITRUVEO_RPC_URL || "https://rpc.vitruveo.ai");
  return {
    bsc,
    vit,
    buyback: new ethers.Wallet(process.env.BUYBACK_PRIVATE_KEY, bsc),
    storage: new ethers.Wallet(process.env.STORAGE_PRIVATE_KEY, vit),
    granter: new ethers.Wallet(process.env.GRANTER_PRIVATE_KEY, vit),
    aiwars: new ethers.Wallet(process.env.AIWARS_PRIVATE_KEY, vit),
    promo: new ethers.Contract(process.env.PROMO_SALE_ADDRESS, PROMO_EVENT_ABI, bsc),
  };
}

// 1. Swap `usdtWei` USDT -> VTRU on PCS V3. Returns VTRU received (wei, as string).
async function stepBuyback(w, usdtWei) {
  const amount = BigInt(usdtWei);
  if (amount <= 0n) return { skipped: true, vtruReceived: "0" };
  const usdt = new ethers.Contract(USDT, ERC20_ABI, w.buyback);
  const quoter = new ethers.Contract(QUOTER, QUOTER_ABI, w.buyback);
  const [quoted] = await quoter.quoteExactInputSingle.staticCall({
    tokenIn: USDT, tokenOut: VTRU_BSC, amountIn: amount, fee: POOL_FEE, sqrtPriceLimitX96: 0,
  });
  const minOut = (quoted * (10000n - SLIPPAGE_BPS)) / 10000n;
  if ((await usdt.allowance(w.buyback.address, SWAP_ROUTER)) < amount) {
    await (await usdt.approve(SWAP_ROUTER, ethers.MaxUint256)).wait();
  }
  const router = new ethers.Contract(SWAP_ROUTER, ROUTER_ABI, w.buyback);
  const vtruToken = new ethers.Contract(VTRU_BSC, ERC20_ABI, w.bsc);
  const before = await vtruToken.balanceOf(w.buyback.address);
  const tx = await router.exactInputSingle({
    tokenIn: USDT, tokenOut: VTRU_BSC, fee: POOL_FEE, recipient: w.buyback.address,
    amountIn: amount, amountOutMinimum: minOut, sqrtPriceLimitX96: 0,
  });
  await tx.wait();
  const received = (await vtruToken.balanceOf(w.buyback.address)) - before;
  return { txHash: tx.hash, vtruReceived: received.toString() };
}

// 2. Send `vtruWei` native VTRU from storage -> VIBE pool.
async function stepPool(w, vtruWei) {
  const amount = BigInt(vtruWei);
  if (amount <= 0n) return { skipped: true };
  const tx = await w.storage.sendTransaction({ to: VIBE, value: amount });
  await tx.wait();
  return { txHash: tx.hash, amount: amount.toString() };
}

// 3. Issue `units` VIBE shares to buyer.
async function stepIssueVibe(w, buyer, units) {
  const vibe = new ethers.Contract(VIBE, VIBE_ABI, w.granter);
  const tx = await vibe.issueVibeNFTBatch([buyer], [BigInt(units)]);
  await tx.wait();
  return { txHash: tx.hash };
}

// 4. Mint `count` AI Wars shards to buyer, tier 1 remaining first, then tier 2.
async function stepMintNfts(w, buyer, count) {
  if (count <= 0) return { minted: 0 };
  const nft = new ethers.Contract(AIWARS_NFT, NFT_ABI, w.aiwars);
  const minted = await nft.tierMinted();
  const rem1 = Math.max(0, Number(await nft.tierSupply(1)) - Number(minted[0]));
  const rem2 = Math.max(0, Number(await nft.tierSupply(2)) - Number(minted[1]));
  const n1 = Math.min(count, rem1);
  const n2 = Math.min(count - n1, rem2);
  const tiers = [...Array(n1).fill(1), ...Array(n2).fill(2)];
  if (tiers.length === 0) return { minted: 0, warning: "tiers 1-2 depleted" };
  const to = Array(tiers.length).fill(buyer);
  const tx = await nft.mintBatch(to, tiers);
  await tx.wait();
  return { minted: tiers.length, tier1: n1, tier2: n2, txHash: tx.hash, short: tiers.length < count };
}

async function processPurchase(w, ev) {
  const id = ev.args.purchaseId.toString();
  const buyer = ev.args.buyer;
  const units = ev.args.units.toString();
  const nftCount = Number(ev.args.nftCount);

  await upsertPurchase(id, buyer, units, nftCount);
  const rec = (await getPurchase(id)) || { steps: {} };
  const steps = rec.steps || {};

  if (!steps.buyback) {
    const r = await stepBuyback(w, ev.args.buyback.toString());
    steps.buyback = r; await saveStep(id, "buyback", r, false);
  }
  if (!steps.pool) {
    const r = await stepPool(w, steps.buyback.vtruReceived);
    steps.pool = r; await saveStep(id, "pool", r, false);
  }
  if (!steps.vibe) {
    const r = await stepIssueVibe(w, buyer, units);
    steps.vibe = r; await saveStep(id, "vibe", r, false);
  }
  if (!steps.nfts) {
    const r = await stepMintNfts(w, buyer, nftCount);
    steps.nfts = r; await saveStep(id, "nfts", r, true);
  } else {
    await saveStep(id, "nfts", steps.nfts, true);
  }
  return { id, buyer, units, nftCount };
}

// Scan a bounded block range for Purchased events, fulfill up to MAX_PURCHASES_PER_RUN,
// and advance the durable cursor. Returns a summary for the cron response.
export async function runFulfillment() {
  await ensureSchema();
  const w = wiring();

  const head = await w.bsc.getBlockNumber();
  const safe = head - CONFIRMATIONS;
  let from = await getCursor();
  if (from == null) {
    from = Number(process.env.PROMO_START_BLOCK || safe);
    await setCursor(from);
  }
  if (safe <= from) return { ok: true, from, to: from, processed: 0, note: "no new blocks" };

  const to = Math.min(safe, from + MAX_BLOCK_RANGE);
  const events = await w.promo.queryFilter(w.promo.filters.Purchased(), from + 1, to);

  const processed = [];
  const failures = [];
  for (const ev of events) {
    if (processed.length >= MAX_PURCHASES_PER_RUN) {
      // Stop before this event's block; resume here next run.
      await setCursor(ev.blockNumber - 1);
      return { ok: true, from, to: ev.blockNumber - 1, processed: processed.length, processedIds: processed, batched: true };
    }
    try {
      const r = await processPurchase(w, ev);
      processed.push(r.id);
    } catch (e) {
      // Don't advance past a failure; it retries next run (steps are idempotent).
      await setCursor(ev.blockNumber - 1);
      failures.push({ id: ev.args?.purchaseId?.toString(), error: e?.shortMessage || e?.message });
      return { ok: false, from, to: ev.blockNumber - 1, processed: processed.length, processedIds: processed, failures };
    }
  }
  await setCursor(to);
  return { ok: true, from, to, processed: processed.length, processedIds: processed };
}
