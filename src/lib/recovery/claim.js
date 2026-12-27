// Server-side vault fund recovery. Pays a vault's recovery amount in native VTRU from the escrow wallet
// (ARTIST_REIMBURSEMENT_KEY) to the vault owner wallet that signed the claim.
//
// Double-pay safety:
//   - the row moves pending -> sending with a conditional update, so only one request can claim it;
//   - the tx is signed locally and its hash + nonce are stored (status sent) BEFORE it is broadcast;
//   - a sent row is only reopened when the chain proves it can never mine: no receipt and the escrow nonce
//     has moved past the stored nonce (another tx took that nonce), or the tx reverted.
import { ethers } from "ethers";
import { sql } from "@/lib/bridge/db";
import { VITRUVEO_CHAIN_ID, providerFor } from "@/lib/bridge/config";

const SIGN_WINDOW_MS = 10 * 60 * 1000;
const STALE_SENDING = "2 minutes";
const LEASE_WAIT_MS = 25_000;
const RECEIPT_WAIT_MS = 30_000;

export const escrowWallet = () => {
  const key = process.env.ARTIST_REIMBURSEMENT_KEY?.trim();
  return key ? new ethers.Wallet(key.startsWith("0x") ? key : "0x" + key, providerFor(VITRUVEO_CHAIN_ID)) : null;
};

// Message the vault owner signs to claim. Rebuilt server-side from the request fields, never taken as-is.
export const claimMessage = ({ vault, account, issuedAt }) =>
  `Vitruveo Scope: Recover Funds\nClaim VTRU from vault: ${ethers.getAddress(vault)}\nTo wallet: ${ethers.getAddress(account)}\nIssued at: ${issuedAt}`;

export function verifyClaim({ vault, account, issuedAt, signature }) {
  const t = Date.parse(issuedAt);
  if (!Number.isFinite(t) || Math.abs(Date.now() - t) > SIGN_WINDOW_MS) throw Object.assign(new Error("Signature expired, sign again"), { status: 400 });
  let signer;
  try {
    signer = ethers.verifyMessage(claimMessage({ vault, account, issuedAt }), signature);
  } catch {
    throw Object.assign(new Error("Invalid signature"), { status: 400 });
  }
  if (signer.toLowerCase() !== account.toLowerCase()) throw Object.assign(new Error("Signature does not match the wallet"), { status: 403 });
}

export function toPublic(row) {
  return {
    vault: ethers.getAddress(row.vault),
    name: row.name || "",
    amount: String(row.amount),
    status: row.status === "claimed" ? "claimed" : row.status === "pending" ? "pending" : "processing",
    txHash: row.tx_hash || null,
    claimedBy: row.claimed_by || null,
    error: row.status === "pending" ? row.error || null : null,
  };
}

const setRow = async (vault, f) => {
  const [row] = await sql`
    update vault_recovery set
      status = coalesce(${f.status ?? null}::text, status),
      claimed_by = case when ${f.clearTx ?? false}::boolean then null else coalesce(${f.claimedBy ?? null}::text, claimed_by) end,
      tx_hash = case when ${f.clearTx ?? false}::boolean then null else coalesce(${f.txHash ?? null}::text, tx_hash) end,
      tx_nonce = case when ${f.clearTx ?? false}::boolean then null else coalesce(${f.txNonce != null ? String(f.txNonce) : null}::bigint, tx_nonce) end,
      claimed_at = case when ${f.status ?? null}::text = 'claimed' then now() else claimed_at end,
      error = ${f.error ?? null}::text,
      updated_at = now()
    where vault = ${vault}
    returning *`;
  return row;
};

// Bring a row in flight up to date with the chain. Returns the fresh row.
export async function reconcile(row) {
  if (!row) return row;
  if (row.status === "sending") {
    // Holder died before signing (no hash was stored, so nothing was broadcast): reopen once stale.
    const [r] = await sql`
      update vault_recovery set status = 'pending', claimed_by = null, updated_at = now()
      where vault = ${row.vault} and status = 'sending' and tx_hash is null and updated_at < now() - ${STALE_SENDING}::interval
      returning *`;
    return r || row;
  }
  if (row.status !== "sent" || !row.tx_hash) return row;
  const p = providerFor(VITRUVEO_CHAIN_ID);
  const rc = await p.getTransactionReceipt(row.tx_hash);
  if (rc?.status === 1) return setRow(row.vault, { status: "claimed" });
  if (rc && rc.status !== 1) return setRow(row.vault, { status: "pending", clearTx: true, error: "Payout transaction reverted; claim again." });
  const w = escrowWallet();
  if (w && row.tx_nonce != null && !(await p.getTransaction(row.tx_hash))) {
    const latest = await p.getTransactionCount(w.address, "latest");
    if (latest > Number(row.tx_nonce)) return setRow(row.vault, { status: "pending", clearTx: true, error: "Payout transaction was dropped; claim again." });
  }
  return row;
}

export async function listForAccount(account) {
  const acct = account.toLowerCase();
  const rows = await sql`select * from vault_recovery where ${acct} = any(wallets) order by amount desc`;
  const out = [];
  for (const r of rows) out.push(await reconcile(r).catch(() => r));
  return out;
}

async function acquireLease() {
  const until = Date.now() + LEASE_WAIT_MS;
  for (;;) {
    const [r] = await sql`
      update vault_recovery_lock set locked_until = now() + interval '60 seconds'
      where k = 'escrow' and (locked_until is null or locked_until < now())
      returning k`;
    if (r) return;
    if (Date.now() > until) throw Object.assign(new Error("The recovery wallet is busy, try again in a minute"), { status: 503 });
    await new Promise((res) => setTimeout(res, 700));
  }
}
const releaseLease = () => sql`update vault_recovery_lock set locked_until = null where k = 'escrow'`;

export async function claim({ vault, account }) {
  const v = vault.toLowerCase();
  const acct = account.toLowerCase();
  let [row] = await sql`select * from vault_recovery where vault = ${v}`;
  if (!row) throw Object.assign(new Error("No recoverable funds for this vault"), { status: 404 });
  if (!row.wallets.includes(acct)) throw Object.assign(new Error("This wallet is not an owner of the vault"), { status: 403 });
  row = await reconcile(row);
  if (row.status !== "pending") return row; // claimed, or another request is processing it
  const wallet = escrowWallet();
  if (!wallet) throw Object.assign(new Error("Recovery wallet is not configured"), { status: 500 });

  // Take the row.
  [row] = await sql`
    update vault_recovery set status = 'sending', claimed_by = ${acct}, error = null, updated_at = now()
    where vault = ${v} and status = 'pending'
    returning *`;
  if (!row) return (await sql`select * from vault_recovery where vault = ${v}`)[0];

  const p = providerFor(VITRUVEO_CHAIN_ID);
  let signed = null;
  try {
    await acquireLease();
    try {
      const amount = BigInt(row.amount);
      const fd = await p.getFeeData();
      const gasPrice = BigInt(fd.gasPrice ?? fd.maxFeePerGas ?? 0n);
      const gasLimit = 21000n;
      const bal = await p.getBalance(wallet.address);
      if (bal < amount + gasPrice * gasLimit) throw new Error("The recovery wallet is underfunded; try again later");
      const nonce = await p.getTransactionCount(wallet.address, "pending");
      const raw = await wallet.signTransaction({
        to: ethers.getAddress(acct), value: amount, nonce, gasLimit, gasPrice, chainId: VITRUVEO_CHAIN_ID, type: 0,
      });
      signed = ethers.Transaction.from(raw);
      row = await setRow(v, { status: "sent", txHash: signed.hash, txNonce: nonce });
      try {
        await p.broadcastTransaction(raw);
      } catch (e) {
        // Only reopen when the node does not have it; otherwise it is in flight and reconcile follows it.
        if (!(await p.getTransaction(signed.hash).catch(() => null))) {
          row = await setRow(v, { status: "pending", clearTx: true, error: "Payout could not be sent; claim again." });
          throw e;
        }
      }
    } finally {
      await releaseLease();
    }
  } catch (e) {
    if (!signed) await setRow(v, { status: "pending", clearTx: true, error: e.shortMessage || e.message });
    throw e;
  }

  const rc = await p.waitForTransaction(signed.hash, 1, RECEIPT_WAIT_MS).catch(() => null);
  if (rc) row = await reconcile(row);
  return row;
}
