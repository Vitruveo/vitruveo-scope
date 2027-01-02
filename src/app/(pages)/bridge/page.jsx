import BridgeClient from "./BridgeClient";

// One bridge page for VTRU and USDT. ?token=usdt preselects USDT; /bridge/vtru and /bridge/usdt redirect here.
export default function BridgePage({ searchParams }) {
  const token = String(searchParams?.token ?? "").toUpperCase() === "USDT" ? "USDT" : "VTRU";
  return <BridgeClient initialToken={token} />;
}

BridgePage.layout = "Blank";
