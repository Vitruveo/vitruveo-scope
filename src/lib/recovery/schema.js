// Vault fund recovery: one row per vault whose VTRU (plus VUSD converted at $0.01/VTRU) is paid out from the
// recovery escrow wallet to one of the vault's owner wallets. No path aliases here: the seed script imports it.
//
// status lifecycle:
//   pending   claimable
//   sending   a claim request holds the row; no tx has been signed yet (reset to pending if it goes stale)
//   sent      tx signed and its hash/nonce stored BEFORE broadcast; waiting for it to mine
//   claimed   payout mined successfully
export const RECOVERY_SCHEMA = [
  `create table if not exists vault_recovery (
    vault text primary key,
    name text not null default '',
    amount numeric(78, 0) not null,
    wallets text[] not null default '{}',
    status text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'claimed')),
    claimed_by text,
    tx_hash text,
    tx_nonce bigint,
    error text,
    claimed_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  )`,
  `create index if not exists vault_recovery_wallets_idx on vault_recovery using gin (wallets)`,
  // Single-row lease so concurrent claims send from the escrow wallet one at a time (no nonce collisions).
  `create table if not exists vault_recovery_lock (k text primary key, locked_until timestamptz)`,
  `insert into vault_recovery_lock (k, locked_until) values ('escrow', null) on conflict (k) do nothing`,
];
