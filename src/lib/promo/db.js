// Durable state for promo fulfillment (Neon Postgres). Replaces the standalone
// worker's .promo/state.json so the cron route is stateless/idempotent on Vercel.
import { neon } from "@neondatabase/serverless";

let _sql;
function db() {
  if (!_sql) {
    if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
    _sql = neon(process.env.DATABASE_URL);
  }
  return _sql;
}

let _ensured = false;
export async function ensureSchema() {
  if (_ensured) return;
  const sql = db();
  await sql`
    create table if not exists promo_purchases (
      id            text primary key,
      buyer         text not null,
      units         bigint not null,
      nft_count     bigint not null,
      steps         jsonb not null default '{}'::jsonb,
      done          boolean not null default false,
      updated_at    timestamptz not null default now()
    )`;
  await sql`
    create table if not exists promo_meta (
      k text primary key,
      v text not null
    )`;
  _ensured = true;
}

export async function getCursor() {
  const sql = db();
  const rows = await sql`select v from promo_meta where k = 'last_block'`;
  return rows.length ? Number(rows[0].v) : null;
}

export async function setCursor(block) {
  const sql = db();
  await sql`
    insert into promo_meta (k, v) values ('last_block', ${String(block)})
    on conflict (k) do update set v = excluded.v`;
}

export async function getPurchase(id) {
  const sql = db();
  const rows = await sql`select * from promo_purchases where id = ${id}`;
  return rows[0] || null;
}

export async function upsertPurchase(id, buyer, units, nftCount) {
  const sql = db();
  await sql`
    insert into promo_purchases (id, buyer, units, nft_count)
    values (${id}, ${buyer.toLowerCase()}, ${String(units)}, ${String(nftCount)})
    on conflict (id) do nothing`;
}

export async function saveStep(id, stepName, result, done) {
  const sql = db();
  // merge one step into the jsonb column, bump done/updated_at
  await sql`
    update promo_purchases
    set steps = steps || ${JSON.stringify({ [stepName]: result })}::jsonb,
        done = ${Boolean(done)},
        updated_at = now()
    where id = ${id}`;
}
