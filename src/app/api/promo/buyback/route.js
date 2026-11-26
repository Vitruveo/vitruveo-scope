import { NextResponse } from "next/server";
import { runBuyback } from "@/lib/promo/buyback";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/promo/buyback
// Header:  x-buyback-secret: <BUYBACK_TRIGGER_SECRET>
// Body:    { "amountUsdt"?: "250", "slippageBps"?: 100, "dryRun"?: true }
// Swaps the buyback wallet's USDT -> VTRU on PancakeSwap V3. Server-only.
export async function POST(req) {
  const secret = process.env.BUYBACK_TRIGGER_SECRET;
  if (!secret) {
    return NextResponse.json({ error: "buyback trigger not configured" }, { status: 503 });
  }
  if (req.headers.get("x-buyback-secret") !== secret) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  let body = {};
  try {
    body = await req.json();
  } catch (_) {
    // empty body is fine — swaps full balance
  }

  try {
    const result = await runBuyback({
      amountUsdt: body.amountUsdt,
      slippageBps: body.slippageBps,
      dryRun: body.dryRun === true,
    });
    return NextResponse.json(result);
  } catch (e) {
    return NextResponse.json({ error: e?.shortMessage || e?.message || "buyback failed" }, { status: 500 });
  }
}
