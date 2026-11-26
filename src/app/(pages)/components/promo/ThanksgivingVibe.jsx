"use client";

import React from "react";
import {
  Box,
  Grid,
  Typography,
  Chip,
  TextField,
  Button,
  Stack,
  Alert,
  Slider,
} from "@mui/material";
import { useAccount, useNetwork, useSwitchNetwork } from "wagmi";
import { readContract, writeContract, waitForTransaction } from "@wagmi/core";
import { ConnectButton } from "@rainbow-me/rainbowkit";

/* ------------------------------------------------------------------ *
 * Thanksgiving VIBE promo — dashboard hero.
 * Split layout: animated engine-block turkey (VIBE brand) on the left,
 * USDT buy panel (BSC) on the right.
 * ------------------------------------------------------------------ */

const BRAND = "#763EBD";
const BRAND_LIGHT = "#9B6FD9";
const AMBER = "#E8A33D";
const RUST = "#C65A2E";

// Sale window (UTC): Nov 27 2026 00:00 .. Dec 5 2026 23:59
const SALE_START = Date.UTC(2026, 10, 27, 0, 0, 0) / 1000;
const SALE_END = Date.UTC(2026, 11, 5, 23, 59, 0) / 1000;

const PRICE_USD = 4; // $/unit
const UNITS_PER_NFT = 25;
const BSC_CHAIN_ID = 56;

// Turkey hero video. Drop the file at vitruveo-scope/public/promo/thanksgiving-turkey.mp4
// (optional poster image alongside it). Loops muted; no controls.
const TURKEY_VIDEO = "/promo/VIBE-Electric-Ring.mp4";
const TURKEY_POSTER = "";

// BSC canonical (Binance-Peg) USDT — 18 decimals.
const USDT_BSC = "0x55d398326f99059fF775485246999027B3197955";
// PromoSale proxy on BSC. Filled in at deploy; empty keeps the panel in preview mode.
const PROMO_SALE = "0xc5cC92E43100bD465bab7eEdAEd595bbC251E13A";
// Test account: flat $1 for any units, buys outside the window, receives VIBE but no NFT.
const TEST_ACCOUNT = "0xC7DD3F6100aF1ebf3bAD007Ae3080B378fbc1C06";

const ERC20_ABI = [
  { name: "allowance", type: "function", stateMutability: "view", inputs: [{ type: "address" }, { type: "address" }], outputs: [{ type: "uint256" }] },
  { name: "approve", type: "function", stateMutability: "nonpayable", inputs: [{ type: "address" }, { type: "uint256" }], outputs: [{ type: "bool" }] },
  { name: "balanceOf", type: "function", stateMutability: "view", inputs: [{ type: "address" }], outputs: [{ type: "uint256" }] },
];

const PROMO_ABI = [
  { name: "buy", type: "function", stateMutability: "nonpayable", inputs: [{ name: "units", type: "uint256" }], outputs: [] },
  {
    name: "quoteFor",
    type: "function",
    stateMutability: "view",
    inputs: [{ name: "buyer", type: "address" }, { name: "units", type: "uint256" }],
    outputs: [
      { name: "cost", type: "uint256" },
      { name: "buyback", type: "uint256" },
      { name: "opsAmount", type: "uint256" },
      { name: "treasuryAmount", type: "uint256" },
      { name: "nftCount", type: "uint256" },
    ],
  },
  { name: "isActive", type: "function", stateMutability: "view", inputs: [], outputs: [{ type: "bool" }] },
  { name: "remainingUnits", type: "function", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  {
    name: "quote",
    type: "function",
    stateMutability: "view",
    inputs: [{ name: "units", type: "uint256" }],
    outputs: [
      { name: "cost", type: "uint256" },
      { name: "buyback", type: "uint256" },
      { name: "opsAmount", type: "uint256" },
      { name: "treasuryAmount", type: "uint256" },
      { name: "nftCount", type: "uint256" },
    ],
  },
];

function useCountdown(targetSec) {
  const [now, setNow] = React.useState(() => Math.floor(Date.now() / 1000));
  React.useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(t);
  }, []);
  const left = Math.max(0, targetSec - now);
  return {
    now,
    left,
    d: Math.floor(left / 86400),
    h: Math.floor((left % 86400) / 3600),
    m: Math.floor((left % 3600) / 60),
    s: left % 60,
  };
}

/* ----------------------------- Turkey ----------------------------- */

function EngineTurkey() {
  return (
    <Box
      aria-label="Thanksgiving VIBE turkey"
      sx={{
        width: "100%",
        maxWidth: 460,
        mx: "auto",
        aspectRatio: "1 / 1",
        borderRadius: "20px",
        overflow: "hidden",
        position: "relative",
        border: "1px solid rgba(118,62,189,0.25)",
        background:
          "radial-gradient(120% 120% at 50% 20%, rgba(118,62,189,0.18) 0%, rgba(10,8,16,0.6) 70%)",
        boxShadow: "0 20px 60px -20px rgba(118,62,189,0.5)",
      }}
    >
      <Box
        component="video"
        src={TURKEY_VIDEO}
        poster={TURKEY_POSTER}
        autoPlay
        loop
        muted
        playsInline
        preload="auto"
        sx={{
          width: "100%",
          height: "100%",
          objectFit: "cover",
          display: "block",
        }}
      />
    </Box>
  );
}

/* --------------------------- Value props -------------------------- */

function ValueProp({ icon, title, body, accent }) {
  return (
    <Stack
      direction="row"
      spacing={1.5}
      sx={{
        p: 1.75,
        borderRadius: "14px",
        background: "rgba(255,255,255,0.03)",
        border: "1px solid rgba(255,255,255,0.08)",
      }}
    >
      <Box
        sx={{
          flexShrink: 0,
          width: 40,
          height: 40,
          borderRadius: "12px",
          display: "grid",
          placeItems: "center",
          fontSize: 20,
          background: `${accent}1f`,
          border: `1px solid ${accent}66`,
        }}
      >
        {icon}
      </Box>
      <Box>
        <Typography sx={{ color: "#fff", fontWeight: 700, fontSize: 15, lineHeight: 1.3 }}>{title}</Typography>
        <Typography sx={{ color: "rgba(255,255,255,0.65)", fontSize: 13.5, lineHeight: 1.45, mt: 0.25 }}>{body}</Typography>
      </Box>
    </Stack>
  );
}

/* --------------------------- Buy panel ---------------------------- */

function BuyPanel() {
  const { address, isConnected } = useAccount();
  const { chain } = useNetwork();
  const { switchNetworkAsync } = useSwitchNetwork();
  const { now } = useCountdown(SALE_START);
  const cd = useCountdown(SALE_START);

  const [units, setUnits] = React.useState(25);
  const [remaining, setRemaining] = React.useState(null);
  const [busy, setBusy] = React.useState(false);
  const [msg, setMsg] = React.useState(null);

  const live = Boolean(PROMO_SALE);
  const isTest = isConnected && address?.toLowerCase() === TEST_ACCOUNT.toLowerCase();
  const beforeStart = now < SALE_START;
  const afterEnd = now > SALE_END;
  const windowOpen = isTest || (!beforeStart && !afterEnd);

  const cost = isTest ? 1 : units > 0 ? units * PRICE_USD : 0;
  const nftCount = isTest ? 0 : units > 0 ? Math.floor(units / UNITS_PER_NFT) : 0;

  // Opening time in the viewer's local timezone (with tz label), so the bare UTC date isn't ambiguous.
  const opensLocal = new Date(SALE_START * 1000).toLocaleString(undefined, {
    month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short",
  });

  React.useEffect(() => {
    let on = true;
    (async () => {
      if (!live) return;
      try {
        const r = await readContract({ address: PROMO_SALE, abi: PROMO_ABI, functionName: "remainingUnits", chainId: BSC_CHAIN_ID });
        if (on) setRemaining(Number(r));
      } catch (_) {}
    })();
    return () => { on = false; };
  }, [live, busy]);

  async function handleBuy() {
    setMsg(null);
    if (!live) return;
    if (!isConnected) { setMsg({ t: "info", m: "Connect your wallet to continue." }); return; }
    if (!Number.isInteger(units) || units <= 0) { setMsg({ t: "error", m: "Enter a whole number of units." }); return; }
    setBusy(true);
    try {
      if (chain?.id !== BSC_CHAIN_ID) {
        if (!switchNetworkAsync) throw new Error("Switch your wallet to BNB Smart Chain.");
        await switchNetworkAsync(BSC_CHAIN_ID);
      }
      const unitsBn = BigInt(units);
      const quoted = await readContract({
        address: PROMO_SALE, abi: PROMO_ABI, functionName: "quoteFor", args: [address, unitsBn], chainId: BSC_CHAIN_ID,
      });
      // viem returns multiple outputs as a positional array; cost is the first.
      const costWei = Array.isArray(quoted) ? quoted[0] : quoted.cost;
      const allowance = await readContract({
        address: USDT_BSC, abi: ERC20_ABI, functionName: "allowance", args: [address, PROMO_SALE], chainId: BSC_CHAIN_ID,
      });
      if (allowance < costWei) {
        const { hash } = await writeContract({
          address: USDT_BSC, abi: ERC20_ABI, functionName: "approve", args: [PROMO_SALE, costWei], chainId: BSC_CHAIN_ID,
        });
        await waitForTransaction({ hash, chainId: BSC_CHAIN_ID });
      }
      const { hash: buyHash } = await writeContract({
        address: PROMO_SALE, abi: PROMO_ABI, functionName: "buy", args: [unitsBn], chainId: BSC_CHAIN_ID,
      });
      await waitForTransaction({ hash: buyHash, chainId: BSC_CHAIN_ID });
      setMsg({ t: "success", m: `Purchased ${units} VIBE. Your VIBE and any AI Wars NFTs will be airdropped on Vitruveo by Dec 4.` });
    } catch (e) {
      setMsg({ t: "error", m: e?.shortMessage || e?.message || "Transaction failed." });
    } finally {
      setBusy(false);
    }
  }

  const disabled = busy || !live || !windowOpen;

  return (
    <Box
      sx={{
        p: { xs: 3, md: 4 },
        borderRadius: "20px",
        background: "linear-gradient(160deg, rgba(118,62,189,0.12) 0%, rgba(255,255,255,0.02) 100%)",
        border: "1px solid rgba(118,62,189,0.35)",
        backdropFilter: "blur(6px)",
      }}
    >
      <Stack direction="row" spacing={1} sx={{ mb: 1.5 }}>
        <Chip label="🦃 THANKSGIVING" size="small" sx={{ fontWeight: 700, letterSpacing: 1, color: AMBER, bgcolor: "rgba(232,163,61,0.12)", border: `1px solid rgba(232,163,61,0.4)` }} />
        <Chip label="STEEP DISCOUNT" size="small" sx={{ fontWeight: 700, letterSpacing: 1, color: BRAND_LIGHT, bgcolor: "rgba(118,62,189,0.14)", border: `1px solid rgba(118,62,189,0.4)` }} />
      </Stack>

      <Typography sx={{ fontSize: { xs: 28, md: 34 }, fontWeight: 800, color: "#fff", lineHeight: 1.1 }}>
        Own a piece of the network
      </Typography>
      <Typography sx={{ color: "rgba(255,255,255,0.7)", mt: 1, mb: 2.5 }}>
        VIBE at <b style={{ color: "#fff" }}>${PRICE_USD}/unit</b> this Thanksgiving — a steep,
        time-boxed discount. Every unit is a revenue share in Vitruveo that starts paying you back.
      </Typography>

      <Stack spacing={1.25} sx={{ mb: 2.5 }}>
        <ValueProp
          icon="📈"
          accent={BRAND_LIGHT}
          title="Every purchase lifts VTRU"
          body="A quarter of what you pay is used to buy VTRU on the open market, and a matching amount of VTRU is paired into the VIBE pool. Your buy is immediate demand on the token."
        />
        <ValueProp
          icon="💰"
          accent={AMBER}
          title="Claims are already waiting"
          body="VIBE revenue has been accruing since day one. The moment you hold a unit, its full share of everything collected so far is yours to claim — you're buying the backlog, not starting from zero."
        />
        <ValueProp
          icon="🎁"
          accent={RUST}
          title="Free AI Wars NFTs"
          body={
            <>
              1 free{" "}
              <a href="https://www.epicaiwars.com" target="_blank" rel="noopener noreferrer" style={{ color: BRAND_LIGHT, textDecoration: "underline" }}>AI Wars</a>{" "}
              Tier&nbsp;1 NFT for every {UNITS_PER_NFT} units in a single purchase.
            </>
          }
        />
      </Stack>

      {isTest && (
        <Alert severity="success" sx={{ mb: 2 }}>
          Test account — flat $1, window ignored, no NFT.
        </Alert>
      )}
      {!isTest && beforeStart && (
        <Alert severity="info" sx={{ mb: 2 }}>
          Opens {opensLocal} · {cd.d}d {cd.h}h {cd.m}m {cd.s}s
        </Alert>
      )}
      {!isTest && afterEnd && <Alert severity="warning" sx={{ mb: 2 }}>This promotion has ended.</Alert>}
      {!live && !afterEnd && (
        <Alert severity="info" sx={{ mb: 2 }}>Sale contract not yet live — check back at launch.</Alert>
      )}

      <Stack direction="row" justifyContent="space-between" alignItems="baseline" sx={{ mb: 0.5 }}>
        <Typography sx={{ color: "rgba(255,255,255,0.6)" }}>VIBE units</Typography>
        <Typography sx={{ color: "#fff", fontWeight: 800, fontSize: 20 }}>{units}</Typography>
      </Stack>
      <Box sx={{ px: 1, mb: 2 }}>
        <Slider
          value={units}
          onChange={(e, v) => setUnits(v)}
          min={5}
          max={100}
          step={5}
          marks
          valueLabelDisplay="auto"
          sx={{
            color: BRAND,
            "& .MuiSlider-thumb": { bgcolor: "#fff" },
            "& .MuiSlider-rail": { color: "rgba(255,255,255,0.2)" },
            "& .MuiSlider-mark": { color: "rgba(255,255,255,0.3)" },
            "& .MuiSlider-valueLabel": { bgcolor: BRAND, color: "#fff", fontWeight: 700 },
          }}
        />
      </Box>

      <Stack direction="row" justifyContent="space-between" sx={{ mb: 0.5 }}>
        <Typography sx={{ color: "rgba(255,255,255,0.6)" }}>Total (USDT)</Typography>
        <Typography sx={{ color: "#fff", fontWeight: 700 }}>${cost.toLocaleString()}</Typography>
      </Stack>
      <Stack direction="row" justifyContent="space-between" sx={{ mb: 2 }}>
        <Typography sx={{ color: "rgba(255,255,255,0.6)" }}>Free AI Wars NFTs</Typography>
        <Typography sx={{ color: AMBER, fontWeight: 700 }}>{nftCount}</Typography>
      </Stack>

      {!isConnected ? (
        <ConnectButton />
      ) : chain?.id !== BSC_CHAIN_ID ? (
        <Button
          fullWidth
          variant="contained"
          onClick={async () => {
            setMsg(null);
            try {
              if (!switchNetworkAsync) throw new Error("Switch your wallet to BNB Smart Chain.");
              await switchNetworkAsync(BSC_CHAIN_ID);
            } catch (e) {
              setMsg({ t: "error", m: e?.shortMessage || e?.message || "Network switch failed." });
            }
          }}
          sx={{ py: 1.25, fontWeight: 800, fontSize: 16, bgcolor: AMBER, color: "#1a1206", "&:hover": { bgcolor: "#f0b44f" } }}
        >
          Switch to BNB Smart Chain
        </Button>
      ) : (
        <Button
          fullWidth
          variant="contained"
          onClick={handleBuy}
          disabled={disabled}
          sx={{
            py: 1.25,
            fontWeight: 800,
            fontSize: 16,
            bgcolor: BRAND,
            "&:hover": { bgcolor: BRAND_LIGHT },
          }}
        >
          {busy ? "Processing…" : windowOpen ? `Buy ${units || 0} VIBE` : `Opens ${opensLocal}`}
        </Button>
      )}

      {isConnected && chain?.id !== BSC_CHAIN_ID && (
        <Typography sx={{ color: "rgba(255,255,255,0.55)", fontSize: 13, mt: 1, textAlign: "center" }}>
          Payment is in USDT on BNB Smart Chain. You&apos;re on {chain?.name || "another network"}.
        </Typography>
      )}

      {remaining != null && (
        <Typography sx={{ color: "rgba(255,255,255,0.5)", fontSize: 13, mt: 1.5, textAlign: "center" }}>
          {remaining.toLocaleString()} units remaining
        </Typography>
      )}

      {msg && (
        <Alert severity={msg.t} sx={{ mt: 2 }} onClose={() => setMsg(null)}>
          {msg.m}
        </Alert>
      )}
    </Box>
  );
}

export default function ThanksgivingVibe() {
  return (
    <Box
      sx={{
        maxWidth: "1200px",
        mx: "auto",
        mb: { xs: 5, md: 8 },
        mt: { xs: 2, md: 3 },
        px: { xs: 1, md: 0 },
      }}
    >
      <Box sx={{ textAlign: "center", maxWidth: "820px", mx: "auto", mb: { xs: 3, md: 4 }, px: 2 }}>
        <Chip
          label="🦃 LIMITED TIME · ENDS DEC 5"
          sx={{
            mb: 3,
            letterSpacing: "2px",
            fontSize: "11px",
            fontWeight: 700,
            color: AMBER,
            bgcolor: "rgba(232,163,61,0.12)",
            border: "1px solid rgba(232,163,61,0.4)",
          }}
        />
        <Typography
          component="h2"
          sx={{
            fontSize: { xs: "38px", sm: "48px", md: "60px" },
            fontWeight: 800,
            lineHeight: 1.15,
            pb: "0.12em",
            background: `linear-gradient(120deg, #ffffff 0%, ${BRAND_LIGHT} 100%)`,
            WebkitBackgroundClip: "text",
            WebkitTextFillColor: "transparent",
            backgroundClip: "text",
          }}
        >
          Thanksgiving VIBE
        </Typography>
        <Typography sx={{ color: "rgba(255,255,255,0.7)", fontSize: { xs: "15px", md: "18px" }, lineHeight: 1.6, mt: 3 }}>
          A steep, time-boxed discount on VIBE — Vitruveo&apos;s revenue-sharing engine. Every
          purchase buys back VTRU and hands you a share of revenue already accrued.
        </Typography>
      </Box>

      <Box
        sx={{
          borderRadius: "24px",
          overflow: "hidden",
          border: "1px solid rgba(118,62,189,0.25)",
          background:
            "radial-gradient(120% 120% at 15% 10%, rgba(118,62,189,0.18) 0%, rgba(10,8,16,0.0) 55%)",
        }}
      >
        <Grid container alignItems="center">
          <Grid item xs={12} md={6} sx={{ p: { xs: 2, md: 4 } }}>
            <EngineTurkey />
          </Grid>
          <Grid item xs={12} md={6} sx={{ p: { xs: 2, md: 4 } }}>
            <BuyPanel />
          </Grid>
        </Grid>
      </Box>
    </Box>
  );
}
