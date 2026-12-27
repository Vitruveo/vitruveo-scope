"use client";

import React, { useCallback, useEffect, useState } from "react";
import Breadcrumb from "@/app/(pages)/layout/shared/breadcrumb/Breadcrumb";
import PageContainer from "@/app/(pages)/components/container/PageContainer";
import { Alert, Box, Button, CircularProgress, IconButton, Link, Paper, Stack, Tooltip, Typography } from "@mui/material";
import { ContentCopy as CopyIcon } from "@mui/icons-material";
import { useAccount, useNetwork, useSwitchNetwork } from "wagmi";
import { signMessage } from "@wagmi/core";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { ethers } from "ethers";

const VITRUVEO_CHAIN_ID = 1490;
const EXPLORER = "https://explorer.vitruveo.ai";

// Must match claimMessage() in src/lib/recovery/claim.js.
const claimMessage = ({ vault, account, issuedAt }) =>
  `Vitruveo Scope: Recover Funds\nClaim VTRU from vault: ${ethers.getAddress(vault)}\nTo wallet: ${ethers.getAddress(account)}\nIssued at: ${issuedAt}`;

const fmtVtru = (wei) =>
  Number(ethers.formatEther(BigInt(wei))).toLocaleString("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const short = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const vaultLabel = (v) => v.name || `Vault ${short(v.vault)}`;

const RPC_URL = "https://rpc.vitruveo.ai";
const NETWORK = [
  { label: "Network name", value: "Vitruveo" },
  { label: "RPC URL", value: RPC_URL, href: RPC_URL },
  { label: "Chain ID", value: "1490" },
  { label: "Currency symbol", value: "VTRU" },
  { label: "Block explorer", value: EXPLORER, href: EXPLORER },
];
const ADD_CHAIN = {
  chainId: "0x" + VITRUVEO_CHAIN_ID.toString(16),
  chainName: "Vitruveo",
  nativeCurrency: { name: "Vitruveo", symbol: "VTRU", decimals: 18 },
  rpcUrls: [RPC_URL],
  blockExplorerUrls: [EXPLORER],
};
const sectionSx = { p: 3, mb: 3, borderRadius: "16px", border: "1px solid rgba(255,255,255,0.08)" };
const bodySx = { color: "rgba(255,255,255,0.75)", lineHeight: 1.7 };

function CopyValue({ value }) {
  const [copied, setCopied] = useState(false);
  return (
    <Tooltip title={copied ? "Copied" : "Copy"}>
      <IconButton
        size="small"
        sx={{ color: "rgba(255,255,255,0.6)", ml: 0.5 }}
        onClick={() => navigator.clipboard?.writeText(value).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })}
      >
        <CopyIcon sx={{ fontSize: 16 }} />
      </IconButton>
    </Tooltip>
  );
}

function AddToMetaMask() {
  const [state, setState] = useState({ busy: false, msg: "", ok: false });
  async function add() {
    const eth = typeof window !== "undefined" ? window.ethereum : null;
    if (!eth) return setState({ busy: false, ok: false, msg: "MetaMask was not detected in this browser." });
    setState({ busy: true, msg: "", ok: false });
    try {
      await eth.request({ method: "wallet_addEthereumChain", params: [ADD_CHAIN] });
      setState({ busy: false, ok: true, msg: "Vitruveo is added to your wallet." });
    } catch (e) {
      setState({ busy: false, ok: false, msg: e?.code === 4001 ? "Request was rejected in the wallet." : e?.message || "Could not add the network." });
    }
  }
  return (
    <Box>
      <Button
        variant="outlined"
        onClick={add}
        disabled={state.busy}
        startIcon={<Box component="img" src="/images/metamask-fox.svg" alt="" sx={{ width: 22, height: 22 }} />}
        sx={{ color: "#fff", borderColor: "rgba(255,255,255,0.3)", textTransform: "none", fontWeight: 600 }}
      >
        {state.busy ? "Check your wallet…" : "Add Vitruveo to MetaMask"}
      </Button>
      {state.msg && (
        <Typography fontSize="0.875rem" mt={1} color={state.ok ? "success.main" : "error.main"}>
          {state.msg}{" "}
          {!state.ok && /not detected/.test(state.msg) && (
            <Link href="https://metamask.io/download/" target="_blank" rel="noopener noreferrer">Install MetaMask</Link>
          )}
        </Typography>
      )}
    </Box>
  );
}

export default function RecoverFunds() {
  const breadcrumb = [{ to: "/", title: "Home" }, { title: "Recover Funds" }];
  const { address, isConnected } = useAccount();
  const { chain } = useNetwork();
  const { switchNetworkAsync } = useSwitchNetwork();
  const onVitruveo = chain?.id === VITRUVEO_CHAIN_ID;

  const [vaults, setVaults] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState({});
  const [errors, setErrors] = useState({});

  const load = useCallback(async () => {
    if (!address) return setVaults(null);
    setLoadError("");
    try {
      const r = await fetch(`/api/recovery?account=${address}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) throw new Error(j.detail || j.error || "Could not load vaults");
      setVaults(j.vaults);
    } catch (e) {
      setLoadError(e.message);
    }
  }, [address]);

  useEffect(() => {
    setVaults(null);
    load();
  }, [load]);

  // Keep polling while a payout is processing.
  useEffect(() => {
    if (!vaults?.some((v) => v.status === "processing")) return;
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [vaults, load]);

  async function handleClaim(v) {
    setErrors((e) => ({ ...e, [v.vault]: "" }));
    setBusy((b) => ({ ...b, [v.vault]: true }));
    try {
      const issuedAt = new Date().toISOString();
      const signature = await signMessage({ message: claimMessage({ vault: v.vault, account: address, issuedAt }) });
      const r = await fetch("/api/recovery/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ vault: v.vault, account: address, issuedAt, signature }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.detail ? `${j.error}: ${j.detail}` : j.error || "Claim failed");
      setVaults((list) => list.map((x) => (x.vault === j.vault ? j : x)));
    } catch (e) {
      const msg = e?.shortMessage || e?.message || String(e);
      setErrors((x) => ({ ...x, [v.vault]: /reject|denied/i.test(msg) ? "Signature request was rejected." : msg }));
    } finally {
      setBusy((b) => ({ ...b, [v.vault]: false }));
    }
  }

  return (
    <PageContainer title="Recover Funds" description="Recover funds from Vitruveo Studio vaults">
      <Breadcrumb title="Recover Funds" items={breadcrumb} />

      <Paper elevation={0} sx={sectionSx}>
        <Typography variant="h4" fontWeight={700} color="white" mb={1.5}>
          Claim VTRU from your Vitruveo Studio vault
        </Typography>
        <Typography sx={bodySx} mb={1}>
          This page lets artists claim the VTRU held in their Vitruveo Studio creator vault. Each vault&apos;s balance was
          recorded, and any VUSD it held was converted to VTRU at $0.01 per VTRU. The total is sent in VTRU to your wallet
          on the Vitruveo network.
        </Typography>
        <Typography sx={bodySx}>
          Claiming is free: you only sign a message to prove you own the vault, and no gas is needed. Each vault can be
          claimed once.
        </Typography>
      </Paper>

      <Paper elevation={0} sx={sectionSx}>
        <Typography variant="h5" fontWeight={700} color="white" mb={1}>
          Step 1. Add the Vitruveo network to your wallet
        </Typography>
        <Typography sx={bodySx} mb={2}>
          One click adds Vitruveo to MetaMask. For other wallets, add a network by hand with these settings.
        </Typography>
        <AddToMetaMask />
        <Box component="table" sx={{ mt: 2.5, borderCollapse: "collapse", "& td": { py: 0.25, pr: 3, fontSize: "0.9rem", verticalAlign: "middle" } }}>
          <tbody>
            {NETWORK.map((n) => (
              <tr key={n.label}>
                <td style={{ color: "rgba(255,255,255,0.65)" }}>{n.label}</td>
                <td style={{ fontFamily: "monospace" }}>
                  {n.href ? (
                    <Link href={n.href} target="_blank" rel="noopener noreferrer" color="#b794f4" underline="hover">{n.value}</Link>
                  ) : (
                    <span style={{ color: "#fff" }}>{n.value}</span>
                  )}
                  <CopyValue value={n.value} />
                </td>
              </tr>
            ))}
          </tbody>
        </Box>
      </Paper>

      <Paper elevation={0} sx={sectionSx}>
        <Typography variant="h5" fontWeight={700} color="white" mb={1}>
          Step 2. Connect the wallet linked to your vault
        </Typography>
        <Typography sx={bodySx} mb={2}>
          Connect the wallet you added to your vault in{" "}
          <Link href="https://studio.vitruveo.xyz" target="_blank" rel="noopener noreferrer" color="#b794f4" underline="hover">Vitruveo Studio</Link>.
          Your claimable vaults appear below once it is connected.
        </Typography>
        <Stack direction="row" spacing={2} alignItems="center">
          <ConnectButton />
          {isConnected && !onVitruveo && (
            <Button variant="outlined" onClick={() => switchNetworkAsync?.(VITRUVEO_CHAIN_ID).catch(() => {})}>
              Switch to Vitruveo
            </Button>
          )}
        </Stack>
      </Paper>

      {isConnected && (
        <Paper elevation={0} sx={sectionSx}>
          <Typography variant="h5" fontWeight={700} color="white" mb={2}>
            Step 3. Claim your VTRU
          </Typography>
          {loadError ? (
            <Alert severity="error" action={<Button color="inherit" size="small" onClick={load}>Retry</Button>}>
              {loadError}
            </Alert>
          ) : vaults === null ? (
            <Stack direction="row" spacing={2} alignItems="center">
              <CircularProgress size={20} />
              <Typography color="rgba(255,255,255,0.75)">Looking up vaults for {short(address)}…</Typography>
            </Stack>
          ) : vaults.length === 0 ? (
            <Typography color="rgba(255,255,255,0.75)">
              No claimable vault funds for{" "}
              <Link href={`${EXPLORER}/address/${address}`} target="_blank" rel="noopener noreferrer" color="#b794f4" underline="hover">{short(address)}</Link>. If you linked a different wallet to your vault, connect that wallet instead.
            </Typography>
          ) : (
            <Stack spacing={2}>
              {vaults.map((v) => (
                <Box key={v.vault}>
                  <Stack direction={{ xs: "column", sm: "row" }} spacing={2} alignItems={{ sm: "center" }} justifyContent="space-between">
                    <Typography color="white" fontSize="1.1rem">
                      {v.status === "claimed" ? "Claimed" : "Claim"} <b>{fmtVtru(v.amount)} VTRU</b> from{" "}
                      <Link href={`${EXPLORER}/address/${v.vault}`} target="_blank" rel="noopener noreferrer" color="#b794f4" underline="hover">
                        <b>{vaultLabel(v)}</b>
                      </Link>
                    </Typography>
                    {v.status === "claimed" ? (
                      v.txHash && (
                        <Link href={`${EXPLORER}/tx/${v.txHash}`} target="_blank" rel="noopener noreferrer" color="#b794f4" underline="hover">
                          View transaction
                        </Link>
                      )
                    ) : v.status === "processing" ? (
                      <Button variant="contained" disabled sx={{ minWidth: 140 }}>
                        <CircularProgress size={18} sx={{ mr: 1 }} /> Sending
                      </Button>
                    ) : (
                      <Button variant="contained" sx={{ minWidth: 140 }} disabled={!!busy[v.vault]} onClick={() => handleClaim(v)}>
                        {busy[v.vault] ? <CircularProgress size={18} /> : "Claim"}
                      </Button>
                    )}
                  </Stack>
                  {(errors[v.vault] || v.error) && (
                    <Typography color="error.main" fontSize="0.875rem" mt={0.5}>
                      {errors[v.vault] || v.error}
                    </Typography>
                  )}
                </Box>
              ))}
            </Stack>
          )}
        </Paper>
      )}
    </PageContainer>
  );
}
