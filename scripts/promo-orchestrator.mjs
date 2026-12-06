// VIBE sale orchestrator (server-only, standalone).
//
// Watches PromoSale `Purchased` events on BSC and, for each purchase, runs the
// four cross-chain fulfillment steps, idempotently and with a durable ledger:
//
//   1. BSC      — swap the purchase's buyback USDT -> VTRU on PancakeSwap V3.
//   2. Vitruveo — send an equal count of native VTRU from the storage wallet
//                 into the VIBE pool (VIBE.receive()).
//   3. Vitruveo — issue `units` of VIBE to the buyer (issueVibeNFTBatch).
//   4. Vitruveo — transfer `nftCount` AI Wars NFTs to the buyer, tier 1 first,
//                 falling back to tier 2 when tier 1 is depleted.
//
// Run:  node scripts/promo-orchestrator.mjs
// Keys and addresses come from env (see REQUIRED below). Plain-ASCII logs only.

import { ethers } from "ethers";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/* ----------------------------- env loading ----------------------------- */

function loadEnv() {
  for (const f of [".env", ".env.local"]) {
    const p = path.join(__dirname, "..", f);
    if (!fs.existsSync(p)) continue;
    for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
      if (!m) continue;
      const key = m[1];
      let val = m[2].replace(/^["']|["']$/g, "");
      if (process.env[key] === undefined) process.env[key] = val;
    }
  }
}
loadEnv();

const CONFIG = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "src/app/config/vtru-contracts.json"), "utf8"));

/* ------------------------------ constants ------------------------------ */

const BSC_RPC = process.env.BSC_RPC_URL || "https://bsc-dataseed.binance.org";
const VITRUVEO_RPC = process.env.VITRUVEO_RPC_URL || "https://rpc.vitruveo.ai";

const USDT = "0x55d398326f99059fF775485246999027B3197955"; // canonical BSC USDT (PKS-quoted)
const VTRU_BSC = CONFIG.bsc.VTRU; // 0xb08504...
const VIBE = CONFIG.mainnet.VIBE; // 0x8e7C7f...
const AIWARS_NFT = process.env.AIWARS_NFT_ADDRESS || "0x269879505D6313Dde37b481C5F4124669638BF91";

const SWAP_ROUTER = "0x13f4EA83D0bd40E75C8222255bc855a974568Dd4"; // PCS V3 SwapRouter
const QUOTER = "0xB048Bbc1Ee6b733FFfCFb9e9CeF7375518e25997"; // PCS QuoterV2
const POOL_FEE = 2500; // 0.25% VTRU/USDT pool (0x76d6B5...)

const POLL_MS = Number(process.env.POLL_INTERVAL_MS || 15000);
const SLIPPAGE_BPS = BigInt(process.env.BUYBACK_SLIPPAGE_BPS || 100);
const CONFIRMATIONS = Number(process.env.PROMO_CONFIRMATIONS || 3);
const SCAN_CHUNK = Number(process.env.PROMO_SCAN_CHUNK || 2000); // max blocks per eth_getLogs
const STATE_FILE = process.env.PROMO_STATE_FILE || path.join(__dirname, "..", ".promo", "state.json");

const REQUIRED = ["PROMO_SALE_ADDRESS", "BUYBACK_PRIVATE_KEY", "STORAGE_PRIVATE_KEY", "GRANTER_PRIVATE_KEY", "AIWARS_PRIVATE_KEY"];

/* -------------------------------- ABIs -------------------------------- */

const PROMO_ABI = [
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

/* ------------------------------- ledger ------------------------------- */

function readState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
  } catch (_) {
    return { lastBlock: Number(process.env.PROMO_START_BLOCK || 0), purchases: {} };
  }
}
function writeState(state) {
  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

const log = (...a) => console.log(new Date().toISOString(), ...a);

/* ------------------------------- wiring ------------------------------- */

const bsc = new ethers.JsonRpcProvider(BSC_RPC);
const vtruveo = new ethers.JsonRpcProvider(VITRUVEO_RPC);

const DUMMY_KEY = "0x0000000000000000000000000000000000000000000000000000000000000001";
const buybackSigner = new ethers.Wallet(process.env.BUYBACK_PRIVATE_KEY || DUMMY_KEY, bsc);
const storageSigner = new ethers.Wallet(process.env.STORAGE_PRIVATE_KEY || DUMMY_KEY, vtruveo);
const granterSigner = new ethers.Wallet(process.env.GRANTER_PRIVATE_KEY || DUMMY_KEY, vtruveo);
const aiwarsSigner = new ethers.Wallet(process.env.AIWARS_PRIVATE_KEY || DUMMY_KEY, vtruveo);

const promo = new ethers.Contract(process.env.PROMO_SALE_ADDRESS || ethers.ZeroAddress, PROMO_ABI, bsc);
const vibe = new ethers.Contract(VIBE, VIBE_ABI, granterSigner);
const nft = new ethers.Contract(AIWARS_NFT, NFT_ABI, aiwarsSigner);

/* ------------------------------- steps -------------------------------- */

// 1. Swap `usdtWei` USDT -> VTRU on PKS V3. Returns VTRU received (wei).
async function stepBuyback(usdtWei) {
  const usdt = new ethers.Contract(USDT, ERC20_ABI, buybackSigner);
  const quoter = new ethers.Contract(QUOTER, QUOTER_ABI, buybackSigner);
  const [quoted] = await quoter.quoteExactInputSingle.staticCall({
    tokenIn: USDT, tokenOut: VTRU_BSC, amountIn: usdtWei, fee: POOL_FEE, sqrtPriceLimitX96: 0,
  });
  const minOut = (quoted * (10000n - SLIPPAGE_BPS)) / 10000n;

  if ((await usdt.allowance(buybackSigner.address, SWAP_ROUTER)) < usdtWei) {
    await (await usdt.approve(SWAP_ROUTER, ethers.MaxUint256)).wait();
  }
  const router = new ethers.Contract(SWAP_ROUTER, ROUTER_ABI, buybackSigner);
  const vtruBefore = await new ethers.Contract(VTRU_BSC, ERC20_ABI, bsc).balanceOf(buybackSigner.address);
  const tx = await router.exactInputSingle({
    tokenIn: USDT, tokenOut: VTRU_BSC, fee: POOL_FEE, recipient: buybackSigner.address,
    amountIn: usdtWei, amountOutMinimum: minOut, sqrtPriceLimitX96: 0,
  });
  await tx.wait();
  const vtruAfter = await new ethers.Contract(VTRU_BSC, ERC20_ABI, bsc).balanceOf(buybackSigner.address);
  const received = vtruAfter - vtruBefore;
  log("  [1] buyback swap", ethers.formatUnits(usdtWei, 18), "USDT ->", ethers.formatUnits(received, 18), "VTRU", tx.hash);
  return { txHash: tx.hash, vtruReceived: received.toString() };
}

// 2. Send `vtruWei` native VTRU from storage -> VIBE pool.
async function stepPool(vtruWei) {
  const tx = await storageSigner.sendTransaction({ to: VIBE, value: BigInt(vtruWei) });
  await tx.wait();
  log("  [2] pool funded", ethers.formatUnits(vtruWei, 18), "VTRU ->", VIBE, tx.hash);
  return { txHash: tx.hash };
}

// 3. Issue `units` VIBE shares to buyer.
async function stepIssueVibe(buyer, units) {
  const tx = await vibe.issueVibeNFTBatch([buyer], [BigInt(units)]);
  await tx.wait();
  log("  [3] issued", units, "VIBE to", buyer, tx.hash);
  return { txHash: tx.hash };
}

// 4. Mint `count` AI Wars shards to buyer. Fill Tier 1 remaining supply first,
//    then Tier 2 (minted on demand by the contract owner; one mintBatch tx).
async function stepMintNfts(buyer, count) {
  if (count <= 0) return { minted: [] };
  const minted = await nft.tierMinted(); // [t1..t5] counts
  const sup1 = Number(await nft.tierSupply(1));
  const sup2 = Number(await nft.tierSupply(2));
  const rem1 = Math.max(0, sup1 - Number(minted[0]));
  const rem2 = Math.max(0, sup2 - Number(minted[1]));

  const n1 = Math.min(count, rem1);
  const n2 = Math.min(count - n1, rem2);
  const tiers = [...Array(n1).fill(1), ...Array(n2).fill(2)];

  if (tiers.length === 0) {
    log(`  [4] WARNING: tiers 1-2 depleted; minted 0/${count} for ${buyer}`);
    return { minted: [] };
  }
  const to = Array(tiers.length).fill(buyer);
  const tx = await nft.mintBatch(to, tiers);
  await tx.wait();
  const record = { count: tiers.length, tier1: n1, tier2: n2, txHash: tx.hash };
  log(`  [4] minted ${tiers.length} AI Wars (${n1} T1 + ${n2} T2) to ${buyer} ${tx.hash}`);
  if (tiers.length < count) {
    log(`  [4] WARNING: only minted ${tiers.length}/${count} for ${buyer} (tiers 1-2 depleted)`);
  }
  return record;
}

/* ---------------------------- orchestration ---------------------------- */

async function processPurchase(state, ev) {
  const id = ev.args.purchaseId.toString();
  const rec = state.purchases[id] || { steps: {} };
  state.purchases[id] = rec;
  const buyer = ev.args.buyer;
  const units = ev.args.units.toString();
  const buybackUsdt = ev.args.buyback.toString();
  const nftCount = Number(ev.args.nftCount);
  log(`purchase #${id} buyer=${buyer} units=${units} nft=${nftCount}`);

  // DEX buyback and the matching pool funding are done manually by the operator; only record what is owed.
  if (!rec.steps.buyback) { rec.steps.buyback = { manual: true, usdt: ethers.formatUnits(buybackUsdt, 18) }; writeState(state); }
  if (!rec.steps.pool) { rec.steps.pool = { manual: true, vtru: rec.steps.buyback.vtruReceived ? ethers.formatEther(rec.steps.buyback.vtruReceived) : null }; writeState(state); }
  if (rec.steps.buyback.manual || rec.steps.pool.manual) {
    log(`purchase #${id} MANUAL: buyback ${rec.steps.buyback.usdt ?? "done"} USDT; pool ${rec.steps.pool.vtru ?? "match manual buyback"} VTRU`);
  }
  if (!rec.steps.vibe) { rec.steps.vibe = await stepIssueVibe(buyer, units); writeState(state); }
  if (!rec.steps.nfts) { rec.steps.nfts = await stepMintNfts(buyer, nftCount); writeState(state); }
  rec.done = true;
  writeState(state);
}

async function tick(state) {
  const head = await bsc.getBlockNumber();
  const safe = head - CONFIRMATIONS;
  // Scan in bounded chunks: public BSC RPCs reject wide eth_getLogs ranges.
  while ((state.lastBlock || 0) + 1 <= safe) {
    const from = (state.lastBlock || 0) + 1;
    const to = Math.min(safe, from + SCAN_CHUNK - 1);
    const events = await promo.queryFilter(promo.filters.Purchased(), from, to);
    for (const ev of events) {
      try {
        await processPurchase(state, ev);
      } catch (e) {
        log(`purchase #${ev.args.purchaseId} FAILED:`, e.shortMessage || e.message, "- will retry next tick");
        return; // stop advancing lastBlock so this block is retried
      }
    }
    state.lastBlock = to;
    writeState(state);
  }
}

async function main() {
  const missing = REQUIRED.filter((k) => !process.env[k]);
  if (missing.length) {
    console.error("Missing required env:", missing.join(", "));
    process.exit(1);
  }
  const state = readState();
  if (!state.lastBlock) {
    state.lastBlock = Number(process.env.PROMO_START_BLOCK || (await bsc.getBlockNumber()));
    writeState(state);
  }
  log("orchestrator up. promo=", process.env.PROMO_SALE_ADDRESS, "fromBlock=", state.lastBlock + 1, "poll=", POLL_MS + "ms");
  log("signers buyback=", buybackSigner.address, "storage=", storageSigner.address, "granter=", granterSigner.address, "aiwars=", aiwarsSigner.address);

  // eslint-disable-next-line no-constant-condition
  while (true) {
    try {
      await tick(state);
    } catch (e) {
      log("tick error:", e.shortMessage || e.message);
    }
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
