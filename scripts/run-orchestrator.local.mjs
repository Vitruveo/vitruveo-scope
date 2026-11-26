// Local test runner for the promo orchestrator.
// Parses vitruveo-scope/.env (no dotenv dep), applies a test role mapping, then
// launches the orchestrator. For localhost end-to-end testing only.
//
//   node scripts/run-orchestrator.local.mjs
//
// Mapping (see preflight): 0xAC51 (SERVICE_PRIVATE_KEY) holds VIBE GRANTER_ROLE and
// native VTRU, so it serves storage + granter + (unused) aiwars. Buyback stays on
// its own wallet (0x6DE2) which must hold BNB for swap gas.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const envPath = path.join(__dirname, "..", ".env");

function parseEnv(file) {
  const out = {};
  if (!fs.existsSync(file)) return out;
  for (const raw of fs.readFileSync(file, "utf8").split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq < 0) continue;
    const k = line.slice(0, eq).trim();
    let v = line.slice(eq + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    out[k] = v;
  }
  return out;
}

const fileEnv = parseEnv(envPath);
const pick = (k) => process.env[k] ?? fileEnv[k];

const buyback = pick("BUYBACK_PRIVATE_KEY");
const service = pick("SERVICE_PRIVATE_KEY"); // 0xAC51: holds GRANTER + VTRU

if (!buyback || !service) {
  console.error("Missing BUYBACK_PRIVATE_KEY or SERVICE_PRIVATE_KEY in", envPath);
  process.exit(1);
}

// Fixed + mapped env for the orchestrator (do not overwrite anything already set).
const defaults = {
  PROMO_SALE_ADDRESS: "0xc5cC92E43100bD465bab7eEdAEd595bbC251E13A",
  BSC_RPC_URL: "https://bsc-mainnet.nodereal.io/v1/a54fef697b604ae3af38fe5cc2d7da0f",
  VITRUVEO_RPC_URL: "https://rpc.vitruveo.ai",
  BUYBACK_PRIVATE_KEY: buyback,
  STORAGE_PRIVATE_KEY: service,
  GRANTER_PRIVATE_KEY: service,
  AIWARS_PRIVATE_KEY: service, // unused for the test account (nftCount = 0)
  PROMO_CONFIRMATIONS: "1", // faster feedback on a local test
  POLL_INTERVAL_MS: "8000",
};
for (const [k, v] of Object.entries(defaults)) if (process.env[k] == null) process.env[k] = v;

// Pin the start block to "now" so only new test buys are processed.
if (process.env.PROMO_START_BLOCK == null) {
  const { ethers } = await import("ethers");
  const bsc = new ethers.JsonRpcProvider(process.env.BSC_RPC_URL);
  process.env.PROMO_START_BLOCK = String((await bsc.getBlockNumber()) - 1);
}

console.log("[local] PROMO_SALE_ADDRESS", process.env.PROMO_SALE_ADDRESS);
console.log("[local] start block", process.env.PROMO_START_BLOCK, "| confirmations", process.env.PROMO_CONFIRMATIONS);
await import("./promo-orchestrator.mjs");
