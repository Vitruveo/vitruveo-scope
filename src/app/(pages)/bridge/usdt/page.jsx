import { redirect } from "next/navigation";

// Old per-token bridge URL, kept for bookmarks and external links.
export default function BridgeUSDTRedirect() {
  redirect("/bridge?token=usdt");
}
