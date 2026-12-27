// Create the vault_recovery tables and load the recovery list.
//   node --env-file=.env scripts/recovery-seed.mjs /path/to/vault-balances.csv [--dry-run]
// CSV columns: key,vault,name,vtru (vtru in decimal VTRU). Owner wallets are read on chain (getVaultWallets).
// Existing rows are never changed (on conflict do nothing), so re-running is safe.
import fs from "fs";
import { neon } from "@neondatabase/serverless";
import { ethers } from "ethers";
import { RECOVERY_SCHEMA } from "../src/lib/recovery/schema.js";

const [csvPath, flag] = process.argv.slice(2);
if (!csvPath) throw new Error("usage: recovery-seed.mjs <csv> [--dry-run]");
const dry = flag === "--dry-run";

const parse = (line) => {
  const out = []; let cur = "", q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
    else if (ch === '"') q = true; else if (ch === ",") { out.push(cur); cur = ""; } else cur += ch;
  }
  out.push(cur);
  return out;
};
const [head, ...lines] = fs.readFileSync(csvPath, "utf8").trim().split(/\r?\n/);
const H = parse(head);
const col = (name) => { const i = H.indexOf(name); if (i < 0) throw new Error("CSV missing column " + name); return i; };
const iv = col("vault"), iname = col("name"), iamt = col("vtru");
const items = lines.map(parse).map((c) => ({ vault: ethers.getAddress(c[iv]), name: c[iname] || "", amount: ethers.parseEther(c[iamt]) }));

const provider = new ethers.JsonRpcProvider(process.env.VITRUVEO_RPC || "https://rpc.vitruveo.ai", 1490, { staticNetwork: true });
const VAULT_ABI = ["function getVaultWallets() view returns (address[])"];
let i = 0;
await Promise.all(Array.from({ length: 12 }, async () => {
  while (i < items.length) {
    const it = items[i++];
    it.wallets = (await new ethers.Contract(it.vault, VAULT_ABI, provider).getVaultWallets()).map((w) => w.toLowerCase());
  }
}));
const noOwner = items.filter((it) => it.wallets.length === 0);
const total = items.reduce((s, it) => s + it.amount, 0n);
console.log(`vaults ${items.length}, total ${ethers.formatEther(total)} VTRU, without owner wallets ${noOwner.length}`);
for (const it of noOwner) console.log("  no owner wallet:", it.vault, it.name);
if (dry) process.exit(0);

const sql = neon(process.env.DATABASE_URL);
for (const stmt of RECOVERY_SCHEMA) await sql.query(stmt);
let inserted = 0;
for (const it of items) {
  const r = await sql`
    insert into vault_recovery (vault, name, amount, wallets)
    values (${it.vault.toLowerCase()}, ${it.name}, ${it.amount.toString()}, ${it.wallets})
    on conflict (vault) do nothing
    returning vault`;
  inserted += r.length;
}
const [{ n, sum }] = await sql`select count(*)::int n, sum(amount)::text sum from vault_recovery`;
console.log(`inserted ${inserted}; table now ${n} rows, ${ethers.formatEther(sum)} VTRU`);
