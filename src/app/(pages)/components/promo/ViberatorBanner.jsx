"use client";

import React from "react";
import { Box, Stack, Typography, Button } from "@mui/material";

/* ------------------------------------------------------------------ *
 * VIBErator banner — links to the VIBErator game.
 * Used on the dashboard home and the VIBE assets page.
 * ------------------------------------------------------------------ */

const PLAY_URL = "https://viberator.vitruveo.ai";
const BRAND = "#763EBD";
const BRAND_LIGHT = "#9B6FD9";
const AMBER = "#E8A33D";
const RUST = "#C65A2E";

const CYAN = "#00e5ff";
const MAGENTA = "#ff2bd6";

// VIBErator logomark (from the VIBErator app, src/components/Logo.tsx).
function ViberatorMark() {
  return (
    <Box component="svg" viewBox="0 0 64 64" aria-hidden sx={{ width: { xs: 130, md: 160 }, height: "auto", flexShrink: 0, filter: "drop-shadow(0 0 22px rgba(139,76,246,0.45))" }}>
      <defs>
        <linearGradient id="vbr-ring" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor={CYAN} />
          <stop offset="1" stopColor={MAGENTA} />
        </linearGradient>
      </defs>
      <circle cx="32" cy="32" r="27" fill="none" stroke="url(#vbr-ring)" strokeWidth="5" strokeLinecap="round" strokeDasharray="150 30" transform="rotate(-30 32 32)">
        <animateTransform attributeName="transform" type="rotate" from="-30 32 32" to="330 32 32" dur="12s" repeatCount="indefinite" />
      </circle>
      <rect x="25" y="13" width="14" height="14" rx="2.5" fill="#1fb8e0" />
      <rect x="11" y="25" width="14" height="14" rx="2.5" fill="#4a6cf0" />
      <rect x="25" y="25" width="14" height="14" rx="2.5" fill="#8b4cf6" />
      <rect x="39" y="25" width="14" height="14" rx="2.5" fill="#c23ee8" />
      <rect x="25" y="39" width="14" height="14" rx="2.5" fill="#f03ab4" />
      <text x="32" y="35.5" textAnchor="middle" fontSize="9" fontWeight="800" fill="#fff" fontFamily="monospace">V</text>
    </Box>
  );
}

export default function ViberatorBanner({ sx }) {
  return (
    <Box
      sx={{
        maxWidth: "1200px",
        mx: "auto",
        mb: { xs: 4, md: 5 },
        borderRadius: "24px",
        overflow: "hidden",
        border: "1px solid rgba(118,62,189,0.35)",
        background: `radial-gradient(120% 140% at 0% 0%, rgba(118,62,189,0.35) 0%, rgba(18,10,34,0.9) 55%, #08060d 100%)`,
        boxShadow: "0 20px 60px -25px rgba(118,62,189,0.6)",
        ...sx,
      }}
    >
      <Stack
        direction={{ xs: "column", md: "row" }}
        alignItems="center"
        spacing={{ xs: 2, md: 4 }}
        sx={{ p: { xs: 3, md: 4 } }}
      >
        <ViberatorMark />

        <Box sx={{ flex: 1, textAlign: { xs: "center", md: "left" } }}>
          <Typography sx={{ color: AMBER, fontWeight: 700, letterSpacing: "2px", fontSize: 12, mb: 1 }}>
            NEW GAME
          </Typography>
          <Typography component="h2" sx={{ fontSize: { xs: 34, md: 44 }, fontWeight: 800, lineHeight: 1.1, letterSpacing: "-0.5px" }}>
            <Box
              component="span"
              sx={{
                background: `linear-gradient(90deg, ${CYAN}, #8b4cf6 50%, ${MAGENTA})`,
                WebkitBackgroundClip: "text",
                WebkitTextFillColor: "transparent",
                backgroundClip: "text",
              }}
            >
              VIBE
            </Box>
            <Box component="span" sx={{ color: "#fff" }}>rator</Box>
          </Typography>
          <Typography sx={{ fontFamily: "monospace", color: "#b4a3d6", fontSize: 12, letterSpacing: "2px", mt: 0.75 }}>
            INCOME BUILDING ENGINE
          </Typography>
          <Typography sx={{ color: "rgba(255,255,255,0.75)", fontSize: { xs: 15, md: 17 }, lineHeight: 1.55, mt: 1.25, maxWidth: 560, mx: { xs: "auto", md: 0 } }}>
            A Tetris-style game of hex-digit tiles. Stack 0 to F in rising order across six lanes,
            use VIBE tiles to clear blocked tiles, and climb the leaderboard.
          </Typography>
          <Stack
            direction="row"
            spacing={1}
            justifyContent={{ xs: "center", md: "flex-start" }}
            sx={{ mt: 2, flexWrap: "wrap", rowGap: 1 }}
          >
            {[["1st", "600"], ["2nd", "300"], ["3rd", "100"]].map(([place, amt]) => (
              <Box
                key={place}
                sx={{
                  px: 1.5,
                  py: 0.75,
                  borderRadius: "10px",
                  background: "rgba(232,163,61,0.1)",
                  border: "1px solid rgba(232,163,61,0.4)",
                }}
              >
                <Typography component="span" sx={{ color: "rgba(255,255,255,0.6)", fontSize: 12, fontWeight: 700, mr: 0.75 }}>
                  {place}
                </Typography>
                <Typography component="span" sx={{ color: "#fff", fontSize: 15, fontWeight: 800 }}>
                  {amt} VIBE
                </Typography>
              </Box>
            ))}
          </Stack>
          <Typography sx={{ color: "rgba(255,255,255,0.5)", fontSize: 12.5, mt: 1 }}>
            Top three on the leaderboard at Jan 1, 00:00 UTC win.
          </Typography>
        </Box>

        <Button
          href={PLAY_URL}
          target="_blank"
          rel="noopener noreferrer"
          variant="contained"
          sx={{
            flexShrink: 0,
            px: 4,
            py: 1.5,
            fontWeight: 800,
            fontSize: 16,
            borderRadius: "12px",
            bgcolor: BRAND,
            boxShadow: `0 0 24px -4px ${BRAND_LIGHT}`,
            "&:hover": { bgcolor: BRAND_LIGHT },
          }}
        >
          Play VIBErator
        </Button>
      </Stack>
    </Box>
  );
}
