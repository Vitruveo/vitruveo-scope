"use client";

import React from "react";
import { Box, Stack, Typography, Button } from "@mui/material";

/* ------------------------------------------------------------------ *
 * VIBErator banner — links to the VIBErator hex-tile game.
 * Used on the dashboard home and the VIBE assets page.
 * ------------------------------------------------------------------ */

const PLAY_URL = "https://viberator.vitruveo.ai";
const BRAND = "#763EBD";
const BRAND_LIGHT = "#9B6FD9";
const AMBER = "#E8A33D";
const RUST = "#C65A2E";

// Flat-top hexagon path, unit radius 1 centered at 0,0.
const HEX = "M1 0 L0.5 0.866 L-0.5 0.866 L-1 0 L-0.5 -0.866 L0.5 -0.866 Z";

// Decorative tile stack: [col, row, label, kind]
const TILES = [
  [0, 0, "3", "n"], [1, 0, "7", "n"], [2, 0, "A", "n"], [3, 0, "VIBE", "v"],
  [0, 1, "1", "n"], [1, 1, "", "g"], [2, 1, "C", "n"], [3, 1, "F", "n"],
  [0, 2, "0", "n"], [1, 2, "5", "n"], [2, 2, "AI", "a"], [3, 2, "E", "n"],
];

function HexStack() {
  const R = 30;
  const W = R * 1.5;
  const H = R * 1.732;
  const fill = { n: "rgba(118,62,189,0.35)", g: "rgba(255,255,255,0.08)", v: BRAND, a: RUST };
  const stroke = { n: BRAND_LIGHT, g: "rgba(255,255,255,0.25)", v: AMBER, a: AMBER };
  return (
    <Box component="svg" viewBox="-40 -40 230 200" aria-hidden sx={{ width: { xs: 200, md: 240 }, height: "auto", flexShrink: 0 }}>
      <style>{`
        @keyframes vbDrop { 0% { transform: translateY(-14px); opacity: 0; } 100% { transform: translateY(0); opacity: 1; } }
        @keyframes vbPulse { 0%,100% { opacity: 1; } 50% { opacity: 0.55; } }
      `}</style>
      {TILES.map(([c, r, label, kind], i) => {
        const x = c * W;
        const y = r * H + (c % 2 ? H / 2 : 0);
        return (
          <g key={i} transform={`translate(${x} ${y})`}>
          <g style={{ animation: `vbDrop 0.5s ease-out ${i * 0.06}s both${kind === "v" ? ", vbPulse 2.4s ease-in-out 1s infinite" : ""}` }}>
            <path d={HEX} transform={`scale(${R - 2})`} fill={fill[kind]} stroke={stroke[kind]} strokeWidth={1.5 / (R - 2)} />
            {label && (
              <text
                textAnchor="middle"
                dominantBaseline="central"
                fontFamily="'Inter','Helvetica Neue',Arial,sans-serif"
                fontWeight="800"
                fontSize={label.length > 2 ? 13 : 20}
                fill={kind === "n" ? "#fff" : "#1a1206"}
              >
                {label}
              </text>
            )}
          </g>
          </g>
        );
      })}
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
        <HexStack />

        <Box sx={{ flex: 1, textAlign: { xs: "center", md: "left" } }}>
          <Typography sx={{ color: AMBER, fontWeight: 700, letterSpacing: "2px", fontSize: 12, mb: 1 }}>
            NEW GAME
          </Typography>
          <Typography
            component="h2"
            sx={{
              fontSize: { xs: 34, md: 44 },
              fontWeight: 800,
              lineHeight: 1.1,
              background: `linear-gradient(120deg, #ffffff 0%, ${BRAND_LIGHT} 60%, ${AMBER} 100%)`,
              WebkitBackgroundClip: "text",
              WebkitTextFillColor: "transparent",
              backgroundClip: "text",
            }}
          >
            VIBErator
          </Typography>
          <Typography sx={{ color: "rgba(255,255,255,0.75)", fontSize: { xs: 15, md: 17 }, lineHeight: 1.55, mt: 1.25, maxWidth: 560, mx: { xs: "auto", md: 0 } }}>
            A Tetris-style game of hex tiles. Stack digits 0 to F in rising order across six lanes,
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
