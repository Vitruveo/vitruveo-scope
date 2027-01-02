"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Breadcrumb from "@/app/(pages)/layout/shared/breadcrumb/Breadcrumb";
import PageContainer from "@/app/(pages)/components/container/PageContainer";

import {
  Grid,
  Box,
  Button,
  Typography,
  TextField,
  Card,
  CardContent,
  Alert,
  Snackbar,
  IconButton,
  Paper,
  CircularProgress,
  Chip,
  Stack,
  Divider,
  AlertTitle,
  Link,
  ToggleButton,
  ToggleButtonGroup,
  InputAdornment,
} from "@mui/material";
import {
  KeyboardArrowDown as ArrowDownIcon,
  CheckCircleOutline as CheckIcon,
  CheckCircle as PassIcon,
  Cancel as FailIcon,
  RadioButtonUnchecked as IdleIcon,
} from "@mui/icons-material";

import { switchNetwork, getAccount } from "@wagmi/core";
import config from "@/app/config/vtru-contracts.json";
import { ethers } from "ethers";
import { useAccount, useNetwork } from "wagmi";
import { createBridge, VITRUVEO_CHAIN_ID, BSC_CHAIN_ID, CHAIN_NAME } from "@/lib/bridge/client";

const VITRUVEO_VTRU = config.mainnet.VTRU;
const BSC_VTRU = config.bsc.VTRU;
// Same contract address on both chains: locks USDT on BSC, mints USDT.b on Vitruveo.
const USDT_BRIDGE = config.mainnet.BridgedUSDT;
const V3_POOL = "0x76d6B57B2bfD62B8b936a6E72904A8FA40bcB5dD"; // PancakeSwap V3 VTRU/USDT 0.25% pool (matches the contract)

// Read-only providers for the wallet-independent bridge stats at the top of the page.
const vitruveoProvider = new ethers.JsonRpcProvider("https://rpc.vitruveo.ai", VITRUVEO_CHAIN_ID);
const bscProvider = new ethers.JsonRpcProvider("https://bsc-dataseed.binance.org", BSC_CHAIN_ID);
const STATS_ABI = ["function totalSupply() view returns (uint256)", "function lockedSupply() view returns (uint256)"];

const VITRUVEO = "vitruveo";
const BINANCE = "binance";
const CHAIN_OF = { [VITRUVEO]: VITRUVEO_CHAIN_ID, [BINANCE]: BSC_CHAIN_ID };
const EXPLORER = {
  [VITRUVEO]: (a) => `https://explorer.vitruveo.ai/address/${a}`,
  [BINANCE]: (a) => `https://bscscan.com/address/${a}`,
};
const STAT_BG = { [VITRUVEO]: "primary.main", [BINANCE]: "#FFF9C4" };

// Everything that differs between the two bridges. The flow, checklist and pending handling are shared.
const TOKEN_UI = {
  VTRU: {
    description: "Bridge VTRU between Vitruveo and Binance Smart Chain",
    defaultFrom: VITRUVEO,
    label: { [VITRUVEO]: "VTRU Coin", [BINANCE]: "VTRU Token" },
    unit: { [VITRUVEO_CHAIN_ID]: "VTRU", [BSC_CHAIN_ID]: "VTRU" },
    balanceKey: { [VITRUVEO]: "vtruCoin", [BINANCE]: "vtruToken" },
    feeFrom: VITRUVEO, // fee is charged only in this direction
    stats: [
      {
        title: "Locked VTRU Coin Balance",
        network: VITRUVEO,
        address: VITRUVEO_VTRU,
        read: () => vitruveoProvider.getBalance(VITRUVEO_VTRU),
      },
      {
        title: "Minted VTRU Token Balance (BSC)",
        network: BINANCE,
        address: BSC_VTRU,
        read: () => new ethers.Contract(BSC_VTRU, STATS_ABI, bscProvider).totalSupply(),
      },
    ],
  },
  USDT: {
    description: "Bridge USDT between BSC and Vitruveo",
    defaultFrom: BINANCE,
    label: { [VITRUVEO]: "USDT.b", [BINANCE]: "USDT" },
    unit: { [VITRUVEO_CHAIN_ID]: "USDT.b", [BSC_CHAIN_ID]: "USDT" },
    balanceKey: { [VITRUVEO]: "usdtb", [BINANCE]: "usdt" },
    feeFrom: BINANCE,
    stats: [
      {
        title: "Locked USDT Balance (BSC)",
        network: BINANCE,
        address: USDT_BRIDGE,
        read: () => new ethers.Contract(USDT_BRIDGE, STATS_ABI, bscProvider).lockedSupply(),
      },
      {
        title: "Minted USDT.b Balance (Vitruveo)",
        network: VITRUVEO,
        address: USDT_BRIDGE,
        read: () => new ethers.Contract(USDT_BRIDGE, STATS_ABI, vitruveoProvider).totalSupply(),
      },
    ],
  },
};
const TOKENS = Object.keys(TOKEN_UI);

// status() items that finishPartial() can complete.
const FINISHABLE = new Set(["receipt", "escrow", "swap"]);

const big = (v) => BigInt(v ?? 0);
const fmt = (v) => parseFloat(ethers.formatEther(big(v))).toFixed(4);
// Wallet balances in the input cards: grouped, at most 2 decimals, so they fit the card.
const fmtBal = (v) => Number(ethers.formatEther(big(v))).toLocaleString("en-US", { maximumFractionDigits: 2 });
const maxStr = (v) => Math.max(0, Math.trunc(Number(ethers.formatEther(big(v))))).toFixed(0);

const SwapInput = ({ isFrom, max, value, setValue, tokenSymbol, tokenBalance, network, disabled }) => (
  <Paper
    elevation={0}
    sx={{
      p: 3,
      height: "100%",
      display: "flex",
      flexDirection: "column",
      borderRadius: 3,
      backgroundColor: network === "binance" ? "#FFF9C4" : "primary.main",
    }}
  >
    <Box display="flex" justifyContent="space-between" alignItems="baseline" gap={1} mb={0.5}>
      <Typography variant="caption" color="grey.900" sx={{ textTransform: "uppercase", fontSize: "0.9rem", letterSpacing: "0.08em" }}>
        {isFrom ? "From" : "To"}
      </Typography>
      <Typography variant="caption" color="grey.900" sx={{ fontSize: "0.9rem" }}>
        {network === "vitruveo" ? "Vitruveo" : "BSC"}
      </Typography>
    </Box>
    <Typography variant="h4" color="grey.900" fontWeight={600}>
      {tokenSymbol}
    </Typography>
    {/* Full balance on its own line so nothing can cover it. */}
    <Typography variant="body1" color="grey.900" mt={0.5} mb={2} sx={{ overflowWrap: "anywhere" }}>
      Balance: <strong>{tokenBalance}</strong>
    </Typography>
    <TextField
      fullWidth
      type="text"
      inputMode="numeric"
      value={value}
      // Whole units only: the bridge contracts drop any fraction.
      onChange={(e) => setValue(e.target.value.split(/[.,]/)[0].replace(/\D/g, "").replace(/^0+(?=\d)/, ""))}
      placeholder="0"
      disabled={!isFrom || disabled}
      variant="outlined"
      sx={{ mt: "auto" }}
      InputProps={{
        style: { fontSize: "1.5rem", color: network === "binance" ? "#757575" : "#212121" },
        endAdornment: isFrom ? (
          <InputAdornment position="end">
            <Button
              size="small"
              variant="contained"
              disableElevation
              onClick={() => setValue(max)}
              disabled={disabled}
              sx={{
                fontWeight: 800,
                minWidth: 56,
                backgroundColor: network === "binance" ? "#FFF176" : "#D1C4E9", // light yellow / light purple
                color: network === "binance" ? "#4A3200" : "#3B0A63", // very dark gold / very dark purple
                "&:hover": { backgroundColor: network === "binance" ? "#FFEE58" : "#B39DDB" },
                "&.Mui-disabled": { backgroundColor: "rgba(0,0,0,0.08)", color: "rgba(0,0,0,0.35)" },
              }}
            >
              MAX
            </Button>
          </InputAdornment>
        ) : undefined,
      }}
    />
  </Paper>
);

export default function BridgeClient({ initialToken = "VTRU" }) {
  const router = useRouter();
  const [token, setToken] = useState(TOKEN_UI[initialToken] ? initialToken : "VTRU");
  const ui = TOKEN_UI[token];
  const otherToken = TOKENS.find((t) => t !== token);

  const [currentFrom, setCurrentFrom] = useState(ui.defaultFrom);
  const [amountStr, setAmountStr] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  // From the bridge API: preflight = { pass, items, fee, balances }, state = { escrow, receipt, receiptFee, items }
  const [pre, setPre] = useState(null);
  const [state, setState] = useState(null);
  // Unfinished transfers on the bridge that is not selected, so they are not hidden by the selector.
  const [otherUnfinished, setOtherUnfinished] = useState(0);

  // Contract-level bridge stats (wallet-independent), in the order of ui.stats
  const [stats, setStats] = useState([null, null]);

  const [toast, setToast] = useState({ open: false, message: "", severity: "success" });
  const showToast = (message, severity = "success") => setToast({ open: true, message, severity });

  // Reactive connection state (works for already-connected wallets, autoConnect, and account switches).
  const { address: account } = useAccount();
  const { chain } = useNetwork();

  // BSC is added to the wagmi config only on the bridge route (see providers.tsx). The bridge client sends
  // through the connected connector's EIP-1193 provider (injected OR WalletConnect) and switches via wagmi.
  const makeBridge = (t, onStatus) =>
    createBridge({
      token: t,
      account,
      getProvider: () => getAccount().connector?.getProvider(),
      switchChain: (chainId) => switchNetwork({ chainId }),
      onStatus,
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const bridge = useMemo(() => (account ? makeBridge(token, setStatus) : null), [account, token]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const otherBridge = useMemo(() => (account ? makeBridge(otherToken, () => {}) : null), [account, otherToken]);

  const fromChainId = CHAIN_OF[currentFrom];
  const toChainId = fromChainId === VITRUVEO_CHAIN_ID ? BSC_CHAIN_ID : VITRUVEO_CHAIN_ID;
  const toNetwork = currentFrom === VITRUVEO ? BINANCE : VITRUVEO;

  function selectToken(t) {
    if (!t || t === token || busy) return;
    setToken(t);
    setCurrentFrom(TOKEN_UI[t].defaultFrom);
    setAmountStr("");
    setPre(null);
    setState(null);
    setError("");
    router.replace(`/bridge?token=${t.toLowerCase()}`, { scroll: false });
  }

  // Latest request wins: amount typing fires several preflights, and a token switch leaves the old
  // bridge's requests in flight.
  const preSeq = useRef(0);
  const statusSeq = useRef(0);
  async function loadPreflight() {
    if (!bridge) return setPre(null);
    const seq = ++preSeq.current;
    try {
      const p = await bridge.preflight(fromChainId, Math.trunc(Number(amountStr)) || 0);
      if (seq === preSeq.current) setPre(p);
    } catch (e) {
      console.error("preflight", e);
    }
  }

  async function loadStatus() {
    const seq = ++statusSeq.current;
    if (!bridge) return setState(null);
    try {
      const s = await bridge.status();
      if (seq === statusSeq.current) setState(s);
    } catch (e) {
      console.error("status", e);
    }
  }

  // Pending items refresh on a timer; the checklist has its own timer below.
  const refresh = () => loadStatus();

  useEffect(() => {
    refresh();
    const id = setInterval(refresh, busy ? 5000 : 15000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bridge, busy]);

  // The other bridge is only checked for unfinished transfers, less often.
  useEffect(() => {
    setOtherUnfinished(0);
    if (!otherBridge) return;
    let live = true;
    const check = () =>
      otherBridge
        .status()
        .then((s) => live && setOtherUnfinished(s.items.filter((i) => FINISHABLE.has(i.kind)).length))
        .catch((e) => console.error("status", e));
    check();
    const id = setInterval(check, 60000);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, [otherBridge]);

  // Run the checklist shortly after the amount or direction changes (and once when the wallet connects), then
  // every 15 s. The timer is recreated on every change, so it always checks the current amount and direction.
  useEffect(() => {
    setPre((p) => (p ? { ...p, pass: false, items: p.items.map((i) => ({ ...i, state: "checking", detail: "Checking…" })) } : p));
    const t = setTimeout(loadPreflight, 400);
    const id = setInterval(loadPreflight, 15000);
    return () => {
      clearTimeout(t);
      clearInterval(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [amountStr, currentFrom, bridge]);

  useEffect(() => {
    let live = true;
    setStats([null, null]);
    async function loadBridgeStats() {
      const res = await Promise.allSettled(ui.stats.map((s) => s.read()));
      if (live) setStats((prev) => res.map((r, i) => (r.status === "fulfilled" ? r.value : prev[i])));
    }
    loadBridgeStats();
    const id = setInterval(loadBridgeStats, 15000);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, [ui]);

  const balances = pre?.balances ?? {};
  const fromBalance = big(balances[ui.balanceKey[currentFrom]]);
  const toBalance = big(balances[ui.balanceKey[toNetwork]]);
  const fee = pre?.fee ?? null;
  const checklist = account ? pre?.items ?? [
    { key: "vitruveo-gas", label: "Gas on Vitruveo", state: "checking", detail: "Checking…" },
    { key: "bsc-gas", label: "Gas on BSC", state: "checking", detail: "Checking…" },
    { key: "usdt-fee", label: "USDT fee on BSC", state: "checking", detail: "Checking…" },
  ] : [];
  const checklistPass = !!pre?.pass;

  const receipt = state?.receipt ?? null;
  const claimFee = state?.receiptFee ?? null; // VTRU forward claims only
  const pending = state?.escrow ?? null;
  const pendingItems = state?.items ?? [];

  const inputInvalid = () => {
    const n = Number(amountStr);
    return n <= 0 || n > Math.trunc(Number(ethers.formatEther(fromBalance)));
  };

  // Run a bridge client action with the page's busy / error / toast handling.
  async function run(fn, success) {
    if (busy || !bridge) return;
    setBusy(true);
    setError("");
    try {
      const out = await fn();
      showToast(typeof success === "function" ? success(out) : success);
    } catch (e) {
      console.error(e);
      setError(e.message);
    } finally {
      setStatus("");
      setBusy(false);
      refresh();
    }
  }

  const handleBridge = () => run(() => bridge.bridge({ from: fromChainId, amount: Math.trunc(Number(amountStr)) }), "Transfer complete!");
  // One path for every partial transfer: an issued receipt, an un-notarized escrow, or a stopped VUSD swap.
  const handleFinish = (target) =>
    run(() => bridge.finishPartial(target), (out) => (out?.kind === "swap" ? "Swap complete!" : "Transfer complete!"));
  const handleCancel = () => run(() => bridge.cancel(), "Escrow cancelled and refunded.");

  const breadcrumb = [
    { to: "/", title: "Home" },
    { title: "Bridge" },
    { title: token },
  ];

  const receiptDestName = receipt ? CHAIN_NAME[Number(receipt.destChainId)] : "";
  const receiptDestUnit = receipt ? ui.unit[Number(receipt.destChainId)] : "";
  const pendingSourceName = pending ? CHAIN_NAME[pending.sourceChainId] : "";
  const pendingSourceUnit = pending ? ui.unit[pending.sourceChainId] : "";

  return (
    <PageContainer title="Bridge" description={ui.description}>
      <Breadcrumb title="Bridge" items={breadcrumb} />
      <Box display="flex" justifyContent="center" mb={3}>
        <ToggleButtonGroup
          exclusive
          color="primary"
          value={token}
          onChange={(_, t) => selectToken(t)}
          disabled={busy}
          aria-label="Token to bridge"
        >
          {TOKENS.map((t) => (
            <ToggleButton key={t} value={t} sx={{ px: 4, fontWeight: 700, fontSize: "1rem" }}>
              {t}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
      </Box>
      <Grid container spacing={3}>
        {ui.stats.map((s, i) => (
          <Grid item xs={12} sm={6} md={6} lg={6} key={s.title}>
            <Paper elevation={0} sx={{ p: 3, height: "100%", borderRadius: 3, backgroundColor: STAT_BG[s.network], textAlign: "center" }}>
              <Typography color={"grey.900"} variant="subtitle1" fontWeight={600}>
                {s.title}
              </Typography>
              <Typography color={"grey.900"} variant="h2" fontWeight={700} my={1}>
                {stats[i] === null ? "..." : Math.trunc(Number(ethers.formatEther(stats[i]))).toLocaleString()}
              </Typography>
              <a
                href={EXPLORER[s.network](s.address)}
                target="_blank"
                rel="noopener noreferrer"
                style={{ fontFamily: "Courier", color: "#212121", fontSize: "14px", wordBreak: "break-all" }}
              >
                {s.address}
              </a>
            </Paper>
          </Grid>
        ))}
      </Grid>
      <Grid container spacing={3}>
        <Grid item xs={12}>
          <Card elevation={0} sx={{ bgcolor: "transparent", backgroundImage: "none" }}>
            <CardContent sx={{ p: 0, "&:last-child": { pb: 0 } }}>
              {account && otherUnfinished > 0 && (
                <Alert
                  severity="info"
                  sx={{ mb: 3 }}
                  action={
                    <Button color="inherit" size="small" disabled={busy} onClick={() => selectToken(otherToken)}>
                      Switch to {otherToken}
                    </Button>
                  }
                >
                  You have {otherUnfinished === 1 ? "an unfinished" : `${otherUnfinished} unfinished`} {otherToken} transfer
                  {otherUnfinished === 1 ? "" : "s"}.
                </Alert>
              )}
              {account && pendingItems.length > 0 && (
                <Stack spacing={1.5} mb={3}>
                  <Typography variant="h6" fontWeight={700}>
                    Pending transactions ({pendingItems.length})
                  </Typography>
                  {pendingItems.map((it) => (
                    <Alert
                      key={it.key}
                      severity={it.severity}
                      sx={{ wordBreak: "break-word" }}
                      action={
                        FINISHABLE.has(it.kind) ? (
                          <Button color="inherit" size="small" disabled={busy} onClick={() => handleFinish(it)}>
                            Finish
                          </Button>
                        ) : undefined
                      }
                      onClose={
                        it.dismissHash
                          ? async () => {
                              await bridge.dismissTx(it.dismissHash).catch(() => {});
                              loadStatus();
                            }
                          : undefined
                      }
                    >
                      <AlertTitle sx={{ fontWeight: 700 }}>{it.title}</AlertTitle>
                      {busy && status && FINISHABLE.has(it.kind) && (
                        <Typography variant="body2" fontWeight={600}>In progress: {status}</Typography>
                      )}
                      {it.reasons.map((r, idx) => (
                        <Typography key={idx} variant="body2">
                          {r}
                        </Typography>
                      ))}
                      {it.links.length > 0 && (
                        <Stack direction="row" spacing={2} mt={0.5}>
                          {it.links.map((l) => (
                            <Link key={l.href} href={l.href} target="_blank" rel="noopener noreferrer" variant="body2">
                              {l.label}
                            </Link>
                          ))}
                        </Stack>
                      )}
                    </Alert>
                  ))}
                </Stack>
              )}
              {!account ? (
                <Typography variant="h6" textAlign="center">
                  Please connect your wallet to bridge {token}
                </Typography>
              ) : receipt ? (
                // ---- Finish step (signed receipt awaiting redemption on the destination) ----
                <Stack spacing={3} alignItems="center" textAlign="center" py={1}>
                  <CheckIcon color="success" sx={{ fontSize: 52 }} />
                  <Box>
                    <Typography variant="h6" fontWeight={700}>Almost done</Typography>
                    <Typography variant="body2" color="text.secondary">
                      {chain?.id === Number(receipt.destChainId)
                        ? `Receive your ${receiptDestUnit} on ${receiptDestName}.`
                        : `Switch to ${receiptDestName} to receive your ${receiptDestUnit}.`}
                    </Typography>
                  </Box>

                  <Box>
                    <Typography variant="h3" fontWeight={800} lineHeight={1}>
                      {fmt(big(receipt.amount) - big(claimFee?.feeVtru))}
                    </Typography>
                    <Typography variant="overline" color="text.secondary">{receiptDestUnit} you receive</Typography>
                  </Box>

                  {claimFee && big(claimFee.feeVtru) > 0n && (
                    <Stack direction="row" spacing={1} justifyContent="center" flexWrap="wrap" useFlexGap>
                      <Chip size="small" variant="outlined" label={`Fee ${fmt(claimFee.feeVtru)} VTRU`} />
                      <Chip size="small" variant="outlined" label={`+ ~${fmt(claimFee.feeUsdt)} USDT`} />
                    </Stack>
                  )}

                  <Button
                    fullWidth
                    variant="contained"
                    size="large"
                    disabled={busy}
                    onClick={() => handleFinish({ kind: "receipt", receiptId: receipt.id })}
                    sx={{ py: 1.8, borderRadius: 3, fontWeight: 700, textTransform: "none" }}
                  >
                    {busy ? status || "Processing…" : `Receive on ${receiptDestName}`}
                  </Button>
                </Stack>
              ) : pending ? (
                // ---- Pending escrow (locked/burned, not yet notarized) ----
                <Stack spacing={3} textAlign="center" py={1}>
                  <Box>
                    <Typography variant="h6" fontWeight={700}>Unfinished transfer</Typography>
                    <Typography variant="body2" color="text.secondary">
                      {parseFloat(ethers.formatEther(big(pending.amount))).toFixed(0)} {pendingSourceUnit} is in progress on {pendingSourceName}.
                    </Typography>
                  </Box>
                  <Stack direction="row" spacing={2}>
                    <Button
                      fullWidth
                      variant="contained"
                      size="large"
                      disabled={busy}
                      onClick={() => handleFinish({ kind: "escrow" })}
                      sx={{ py: 1.6, borderRadius: 3, fontWeight: 700, textTransform: "none" }}
                    >
                      {busy ? status || "Processing…" : "Continue"}
                    </Button>
                    <Button
                      fullWidth
                      variant="outlined"
                      color="error"
                      size="large"
                      disabled={busy}
                      onClick={handleCancel}
                      sx={{ py: 1.6, borderRadius: 3, fontWeight: 700, textTransform: "none" }}
                    >
                      Cancel &amp; refund
                    </Button>
                  </Stack>
                </Stack>
              ) : (
                // ---- Normal bridge form ----
                <Box>
                  <Typography variant="h4" fontWeight={600} mb={3}>
                    Move {token} between {CHAIN_NAME[fromChainId]} and {CHAIN_NAME[toChainId]}
                  </Typography>
                  <Box display="flex" flexDirection={{ xs: "column", md: "row" }} gap={3} alignItems="stretch">
                  <Box flex={2} minWidth={0} display="flex" flexDirection="column" gap={3}>
                  <Box display="flex" flexDirection={{ xs: "column", md: "row" }} gap={3} flex={1}>
                    <Box flex={1} minWidth={0}>
                      <SwapInput
                        isFrom
                        max={maxStr(fromBalance)}
                        value={amountStr}
                        setValue={setAmountStr}
                        tokenSymbol={ui.label[currentFrom]}
                        tokenBalance={fmtBal(fromBalance)}
                        network={currentFrom}
                        disabled={busy}
                      />
                    </Box>
                    <Box display="flex" justifyContent="center" alignItems="center">
                      <IconButton
                        onClick={() => setCurrentFrom(toNetwork)}
                        disabled={busy}
                        sx={{ border: 1, borderColor: "grey.300", width: 64, height: 64 }}
                      >
                        <ArrowDownIcon sx={{ fontSize: 40, transform: { xs: "none", md: "rotate(-90deg)" } }} />
                      </IconButton>
                    </Box>
                    <Box flex={1} minWidth={0}>
                      <SwapInput
                        isFrom={false}
                        max="0"
                        value={amountStr}
                        setValue={setAmountStr}
                        tokenSymbol={ui.label[toNetwork]}
                        tokenBalance={fmtBal(toBalance)}
                        network={toNetwork}
                        disabled
                      />
                    </Box>
                  </Box>
                  <Box display="flex" justifyContent="center">
                    <Button
                      fullWidth
                      variant="contained"
                      size="large"
                      disabled={busy || inputInvalid() || !checklistPass}
                      onClick={handleBridge}
                      sx={{ py: 1.8, borderRadius: 3, fontSize: "1.05rem", fontWeight: 700, textTransform: "none" }}
                    >
                      {busy ? status || "Processing…" : `Bridge ${token}`}
                    </Button>
                  </Box>
                  </Box>
                    <Box flex={1} minWidth={0} p={3} sx={{ borderRadius: 3, bgcolor: "action.hover" }}>
                    {currentFrom !== ui.feeFrom ? (
                      <Chip size="small" variant="outlined" color="success" label={`No fee · ${CHAIN_NAME[fromChainId]} → ${CHAIN_NAME[toChainId]}`} />
                    ) : token === "VTRU" ? (
                      <>
                        <Box display="flex" alignItems="center" gap={1} mb={1.5}>
                          <Typography variant="subtitle2" fontWeight={700}>Bridge fee</Typography>
                          <Chip label="2%" size="small" color="primary" sx={{ fontWeight: 700 }} />
                        </Box>
                        <Stack direction="row" spacing={1} mb={1.5} flexWrap="wrap" useFlexGap>
                          <Chip size="small" variant="outlined" label={fee ? `1% VTRU · ${fmt(fee.feeVtru)}` : "1% VTRU"} />
                          <Chip size="small" variant="outlined" label={fee ? `1% USDT · ~${fmt(fee.feeUsdt)}` : "1% USDT"} />
                        </Stack>
                        <Typography variant="caption" color="text.secondary" display="block">
                          Seeds permanent VTRU/USDT liquidity on PancakeSwap (position burned).
                        </Typography>
                      </>
                    ) : (
                      <>
                        <Box display="flex" alignItems="center" gap={1} mb={1.5}>
                          <Typography variant="subtitle2" fontWeight={700}>Bridge fee</Typography>
                          <Chip label="1%" size="small" color="primary" sx={{ fontWeight: 700 }} />
                        </Box>
                        <Stack direction="row" spacing={1} mb={1.5} flexWrap="wrap" useFlexGap>
                          <Chip size="small" variant="outlined" label={fee ? `Fee ${fmt(fee.feeUsdt)} USDT` : "1% USDT"} />
                          {fee && <Chip size="small" variant="outlined" label={`You receive ~${fmt(fee.receive)} USDT.b`} />}
                        </Stack>
                        <Typography variant="caption" color="text.secondary" display="block">
                          Charged on BSC when bridging USDT to Vitruveo.
                        </Typography>
                      </>
                    )}
                    <Divider sx={{ my: 1.5 }} />
                    <Typography variant="subtitle2" fontWeight={700} mb={1}>Pre-bridge checklist</Typography>
                    <Stack spacing={1.25}>
                      {checklist.map((i) => (
                        <Box key={i.key} display="flex" gap={1} alignItems="flex-start">
                          <Box pt={0.25} lineHeight={0}>
                            {i.state === "ok" ? (
                              <PassIcon color="success" fontSize="small" />
                            ) : i.state === "fail" ? (
                              <FailIcon color="error" fontSize="small" />
                            ) : i.state === "checking" ? (
                              <CircularProgress size={16} />
                            ) : (
                              <IdleIcon color="disabled" fontSize="small" />
                            )}
                          </Box>
                          <Box minWidth={0}>
                            <Typography variant="body2" fontWeight={600}>{i.label}</Typography>
                            <Typography variant="caption" color={i.state === "fail" ? "error" : "text.secondary"} display="block">
                              {i.detail}
                            </Typography>
                          </Box>
                        </Box>
                      ))}
                    </Stack>
                    </Box>
                  </Box>

                </Box>
              )}

              {error ? (
                <Box mt={3}>
                  <Alert severity="error" onClose={() => setError("")} sx={{ wordBreak: "break-word" }}>
                    {error}
                  </Alert>
                </Box>
              ) : busy && status ? (
                <Box mt={3} display="flex" alignItems="center" gap={1.5}>
                  <CircularProgress size={18} />
                  <Typography variant="body2" color="text.secondary">
                    {status}
                  </Typography>
                </Box>
              ) : null}
            </CardContent>
          </Card>
        </Grid>
      </Grid>

      <Box mt={3} sx={{ borderRadius: 3, overflow: "hidden", lineHeight: 0 }}>
        <iframe
          title="VTRU/USDT PancakeSwap chart"
          src={`https://www.dextools.io/widget-chart/en/bnb/pe-light/${V3_POOL.toLowerCase()}?theme=dark&chartType=2&chartResolution=30&drawingToolbars=false`}
          width="100%"
          height="500"
          style={{ border: 0 }}
          allow="clipboard-write"
        />
      </Box>

      <Snackbar open={toast.open} autoHideDuration={6000} onClose={() => setToast({ ...toast, open: false })}>
        <Alert onClose={() => setToast({ ...toast, open: false })} severity={toast.severity} sx={{ width: "100%" }}>
          {toast.message}
        </Alert>
      </Snackbar>
    </PageContainer>
  );
}
