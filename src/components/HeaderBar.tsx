"use client";

import { useEffect, useState } from "react";
import { Activity, Wallet } from "lucide-react";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import type { HealthApiResponse } from "@/lib/coingecko/types";

interface HeaderBarProps {
  health: HealthApiResponse | null;
  healthLoading: boolean;
}

function getModeStyle(health: HealthApiResponse | null, loading: boolean) {
  if (loading || !health) {
    return {
      dotClass: "bg-terminal-muted animate-pulse",
      label: "CoinGecko: Checking...",
    };
  }
  if (health.coingecko.mode === "pro") {
    return {
      dotClass: "bg-signal-emerald",
      label: "CoinGecko: Pro Analyst",
    };
  }
  if (health.coingecko.mode === "demo") {
    return {
      dotClass: "bg-signal-sky",
      label: "CoinGecko: Demo",
    };
  }
  return {
    dotClass: "bg-signal-amber",
    label: "CoinGecko: Public",
  };
}

export function HeaderBar({ health, healthLoading }: HeaderBarProps) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const modeInfo = getModeStyle(health, healthLoading);

  return (
    <header className="sticky top-0 z-30 border-b border-terminal-border bg-terminal-panel/90 backdrop-blur">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-signal-emerald/30 bg-signal-emerald/10 text-signal-emerald">
            <Activity className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base font-semibold tracking-tight text-slate-100">
                RangeDrift
              </h1>
              <span className="rounded border border-terminal-border bg-terminal-elevated px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-terminal-muted">
                Solana CLMM
              </span>
            </div>
            <p className="text-xs text-terminal-muted">
              LP Planner &amp; Rebalance Trap Simulator
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 rounded-md border border-terminal-border bg-terminal-elevated px-2.5 py-1.5 font-mono text-[11px] text-slate-300">
            <span className={`h-2 w-2 rounded-full ${modeInfo.dotClass}`} />
            <span>{modeInfo.label}</span>
            <span className="text-terminal-border">|</span>
            <span className="text-terminal-muted">
              Solana: {health?.solana.network ?? "mainnet-beta"}
            </span>
          </div>

          {mounted ? (
            <WalletMultiButton />
          ) : (
            <div className="inline-flex h-8 items-center gap-1.5 rounded-md border border-terminal-border bg-terminal-elevated px-3 font-mono text-xs text-terminal-muted">
              <Wallet className="h-3.5 w-3.5" />
              <span>Select Wallet</span>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
