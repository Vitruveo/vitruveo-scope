import { NextResponse } from "next/server";
import { runFulfillment } from "@/lib/promo/fulfill";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300; // seconds; requires a Vercel plan that allows it

// GET /api/promo/cron
// Driven by Vercel Cron (see vercel.json). Vercel sends `Authorization: Bearer <CRON_SECRET>`
// when CRON_SECRET is set; we require it so the endpoint can't be triggered publicly.
export async function GET(req) {
  const secret = process.env.CRON_SECRET;
  if (secret) {
    const auth = req.headers.get("authorization");
    if (auth !== `Bearer ${secret}`) {
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    }
  }
  try {
    const result = await runFulfillment();
    return NextResponse.json(result, { status: result.ok ? 200 : 500 });
  } catch (e) {
    return NextResponse.json({ error: e?.shortMessage || e?.message || "fulfillment failed" }, { status: 500 });
  }
}
