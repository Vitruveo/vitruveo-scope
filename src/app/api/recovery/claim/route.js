import { ethers } from "ethers";
import { errMsg } from "@/lib/bridge/config";
import { fail, json } from "@/lib/bridge/http";
import { claim, toPublic, verifyClaim } from "@/lib/recovery/claim";

export const maxDuration = 60;

// POST /api/recovery/claim { vault, account, issuedAt, signature }
// signature: personal_sign by account over claimMessage({ vault, account, issuedAt }).
export async function POST(req) {
  try {
    const { vault, account, issuedAt, signature } = await req.json();
    if (!ethers.isAddress(vault) || !ethers.isAddress(account)) return fail(req, 400, "Invalid address");
    if (typeof issuedAt !== "string" || typeof signature !== "string") return fail(req, 400, "Missing signature");
    verifyClaim({ vault, account, issuedAt, signature });
    return json(req, toPublic(await claim({ vault, account })));
  } catch (e) {
    console.error("recovery claim", e);
    return fail(req, e.status || 500, e.status ? e.message : "Claim failed", e.status ? undefined : errMsg(e));
  }
}
