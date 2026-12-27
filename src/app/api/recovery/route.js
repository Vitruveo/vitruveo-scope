import { ethers } from "ethers";
import { errMsg } from "@/lib/bridge/config";
import { fail, json } from "@/lib/bridge/http";
import { listForAccount, toPublic } from "@/lib/recovery/claim";

// GET /api/recovery?account=0x...  vaults this wallet can recover funds from, with claim status.
export async function GET(req) {
  const account = new URL(req.url).searchParams.get("account");
  if (!account || !ethers.isAddress(account)) return fail(req, 400, "Invalid account");
  try {
    return json(req, { account: ethers.getAddress(account), vaults: (await listForAccount(account)).map(toPublic) });
  } catch (e) {
    console.error("recovery list", e);
    return fail(req, 500, "Could not load vaults", errMsg(e));
  }
}
