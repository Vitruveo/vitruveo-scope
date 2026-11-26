// SERVER-ONLY. Swaps the buyback wallet's canonical BSC USDT into VTRU on
// PancakeSwap V3. Never import this from a client component — it reads
// BUYBACK_PRIVATE_KEY. (The $1/unit buyback funds accumulate in the buyback
// wallet via PromoSale; this drains them to VTRU.)

import { ethers } from "ethers";
import config from "@/app/config/vtru-contracts.json";

// Canonical Binance-Peg USDT (18 decimals) — the token the PancakeSwap V3
// VTRU pool is quoted against. config.bsc.BridgedUSDT is a DIFFERENT token with
// no PKS liquidity, so it is intentionally not used here.
const USDT = "0x55d398326f99059fF775485246999027B3197955";
const VTRU = config.bsc.VTRU; // 0xb08504D245713Ca9692C8fA605E76A0A11Ed4955
const POOL_FEE = 2500; // 0.25% tier holds the liquidity

const SWAP_ROUTER = "0x13f4EA83D0bd40E75C8222255bc855a974568Dd4"; // PancakeSwap V3 SwapRouter
const QUOTER = "0xB048Bbc1Ee6b733FFfCFb9e9CeF7375518e25997"; // PancakeSwap QuoterV2

const ERC20_ABI = [
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address,address) view returns (uint256)",
  "function approve(address,uint256) returns (bool)",
  "function decimals() view returns (uint8)",
];
const QUOTER_ABI = [
  "function quoteExactInputSingle((address tokenIn,address tokenOut,uint256 amountIn,uint24 fee,uint160 sqrtPriceLimitX96)) returns (uint256 amountOut,uint160,uint32,uint256)",
];
const ROUTER_ABI = [
  "function exactInputSingle((address tokenIn,address tokenOut,uint24 fee,address recipient,uint256 amountIn,uint256 amountOutMinimum,uint160 sqrtPriceLimitX96)) payable returns (uint256 amountOut)",
];

function getSigner() {
  const key = process.env.BUYBACK_PRIVATE_KEY;
  if (!key) throw new Error("BUYBACK_PRIVATE_KEY is not set");
  const rpc = process.env.BSC_RPC_URL || "https://bsc-dataseed.binance.org";
  return new ethers.Wallet(key, new ethers.JsonRpcProvider(rpc));
}

/**
 * Swap USDT -> VTRU from the buyback wallet.
 * @param {object} [opts]
 * @param {string|bigint} [opts.amountUsdt] Human USDT amount (e.g. "250"). Omit to swap the full balance.
 * @param {number} [opts.slippageBps] Max slippage in basis points (default env BUYBACK_SLIPPAGE_BPS or 100 = 1%).
 * @param {boolean} [opts.dryRun] Quote only; do not send a transaction.
 */
export async function runBuyback(opts = {}) {
  const signer = getSigner();
  const me = await signer.getAddress();
  const usdt = new ethers.Contract(USDT, ERC20_ABI, signer);

  const balance = await usdt.balanceOf(me);
  const amountIn = opts.amountUsdt != null ? ethers.parseUnits(String(opts.amountUsdt), 18) : balance;
  if (amountIn <= 0n) return { ok: false, reason: "no USDT to swap", balance: balance.toString() };
  if (amountIn > balance) throw new Error(`amount ${amountIn} exceeds balance ${balance}`);

  const quoter = new ethers.Contract(QUOTER, QUOTER_ABI, signer);
  const [quotedOut] = await quoter.quoteExactInputSingle.staticCall({
    tokenIn: USDT, tokenOut: VTRU, amountIn, fee: POOL_FEE, sqrtPriceLimitX96: 0,
  });

  const slippageBps = BigInt(opts.slippageBps ?? Number(process.env.BUYBACK_SLIPPAGE_BPS ?? 100));
  const minOut = (quotedOut * (10000n - slippageBps)) / 10000n;

  const quote = {
    from: me,
    amountInUsdt: ethers.formatUnits(amountIn, 18),
    quotedVtru: ethers.formatUnits(quotedOut, 18),
    minVtru: ethers.formatUnits(minOut, 18),
    slippageBps: Number(slippageBps),
    fee: POOL_FEE,
  };
  if (opts.dryRun) return { ok: true, dryRun: true, quote };

  const allowance = await usdt.allowance(me, SWAP_ROUTER);
  if (allowance < amountIn) {
    const approveTx = await usdt.approve(SWAP_ROUTER, ethers.MaxUint256);
    await approveTx.wait();
  }

  const router = new ethers.Contract(SWAP_ROUTER, ROUTER_ABI, signer);
  const tx = await router.exactInputSingle({
    tokenIn: USDT,
    tokenOut: VTRU,
    fee: POOL_FEE,
    recipient: me,
    amountIn,
    amountOutMinimum: minOut,
    sqrtPriceLimitX96: 0,
  });
  const receipt = await tx.wait();
  return { ok: receipt.status === 1, txHash: tx.hash, block: receipt.blockNumber, quote };
}
