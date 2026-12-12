"use client";

import { useEffect, useState } from "react";
import { Check, CheckCircle2, Copy, Database, Sigma, X } from "lucide-react";
import { COINGECKO_ATTRIBUTION_URL } from "@/lib/constants";
import type { NormalizedPool, ResponseMeta } from "@/lib/coingecko/types";
import {
  formatBps,
  formatPrice,
  formatTimestamp,
  formatUsdCompact,
} from "@/lib/format";
import type { SimulationResult } from "@/lib/math/rebalance-sim";

interface InspectMathDrawerProps {
  open: boolean;
  onClose: () => void;
  pool: NormalizedPool | null;
  capitalUsd: number;
  days: 7 | 14 | 30;
  feeTierIsOverridden: boolean;
  simulation: SimulationResult | null;
  poolsMeta: ResponseMeta | null;
  ohlcvMeta: ResponseMeta | null;
  riskMeta: ResponseMeta | null;
}

export function InspectMathDrawer({
  open,
  onClose,
  pool,
  capitalUsd,
  days,
  feeTierIsOverridden,
  simulation,
  poolsMeta,
  ohlcvMeta,
  riskMeta,
}: InspectMathDrawerProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  if (!open || !simulation) return null;

  const { lazyHold, activeRebalance, hodl } = simulation.strategies;
  const { mathAudit } = simulation;

  const lazyDiff = lazyHold.finalValueUsd - hodl.finalValueUsd;
  const lazyAccounting = lazyHold.feesEarnedUsd + lazyHold.impermanentLossUsd;
  const lazyResidual = Math.abs(lazyDiff - lazyAccounting);

  const activeDiff = activeRebalance.finalValueUsd - hodl.finalValueUsd;
  const activeAccounting =
    activeRebalance.feesEarnedUsd +
    activeRebalance.impermanentLossUsd -
    activeRebalance.rebalanceCostUsd;
  const activeResidual = Math.abs(activeDiff - activeAccounting);

  const provenanceRows = [
    { label: "Pools Discovery", meta: poolsMeta },
    { label: `Pool OHLCV (${days}D)`, meta: ohlcvMeta },
    { label: "Token Safety Info", meta: riskMeta },
  ].filter((item) => item.meta !== null);

  async function handleCopyAuditJson() {
    if (!simulation) return;
    const payload = {
      pool: pool
        ? {
            dex: pool.dexName,
            name: pool.name,
            address: pool.address,
            tvlUsd: pool.tvlUsd,
            volume24hUsd: pool.volume24hUsd,
            feeTierSource: feeTierIsOverridden ? "custom_override" : pool.feeTierSource,
          }
        : null,
      capitalUsd,
      days,
      strategies: simulation.strategies,
      rebalanceTrapDetected: simulation.rebalanceTrapDetected,
      rebalanceTrapDeltaUsd: simulation.rebalanceTrapDeltaUsd,
      identityCheck: {
        lazyResidualUsd: lazyResidual,
        activeResidualUsd: activeResidual,
      },
      mathAudit,
      rebalanceEvents: simulation.rebalanceEvents,
      coingeckoProvenance: provenanceRows.map((r) => ({
        scope: r.label,
        ...r.meta,
      })),
    };

    try {
      await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore clipboard failures in restricted frames
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Inspect Math and Data Sources"
    >
      <div
        className="flex h-full w-full max-w-xl flex-col border-l border-terminal-border bg-terminal-panel shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drawer Header */}
        <div className="flex items-center justify-between gap-3 border-b border-terminal-border px-5 py-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">
              Inspect Math &amp; CoinGecko Data Sources
            </h2>
            <p className="text-xs text-terminal-muted">
              Full formula audit &amp; upstream endpoint provenance
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopyAuditJson}
              className="inline-flex items-center gap-1.5 rounded-md border border-terminal-border bg-terminal-elevated px-2.5 py-1.5 font-mono text-[11px] text-slate-200 hover:border-slate-500"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-signal-emerald" />
                  <span className="text-signal-emerald">Copied JSON</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>Copy Audit JSON</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close audit drawer"
              className="rounded-md p-1.5 text-terminal-muted hover:bg-terminal-elevated hover:text-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5 text-xs">
          {/* 1. Mathematical Identity Verification */}
          <section className="rounded-lg border border-signal-emerald/40 bg-signal-emerald/5 p-3.5">
            <div className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-2 font-semibold text-emerald-100">
                <CheckCircle2 className="h-4 w-4 text-signal-emerald" />
                <span>Live Mathematical Identity Check</span>
              </div>
              <span className="rounded border border-signal-emerald/50 bg-signal-emerald/15 px-2 py-0.5 font-mono text-[10px] text-signal-emerald">
                {lazyResidual < 1e-6 && activeResidual < 1e-6
                  ? "EXACT MATCH"
                  : "CHECK"}
              </span>
            </div>

            <div className="space-y-2 font-mono text-[11px] tabular-nums text-slate-200">
              <div className="rounded border border-terminal-border bg-terminal-bg p-2.5">
                <div className="text-terminal-muted">LazyHold − HODL === Fees + IL</div>
                <div className="mt-1">
                  ${lazyDiff.toFixed(4)} === ${lazyAccounting.toFixed(4)} (residual: $
                  {lazyResidual.toExponential(2)})
                </div>
              </div>
              <div className="rounded border border-terminal-border bg-terminal-bg p-2.5">
                <div className="text-terminal-muted">
                  Active − HODL === Fees + IL − RebalanceCost
                </div>
                <div className="mt-1">
                  ${activeDiff.toFixed(4)} === ${activeAccounting.toFixed(4)} (residual: $
                  {activeResidual.toExponential(2)})
                </div>
              </div>
            </div>
          </section>

          {/* 2. Core CLMM Formulas */}
          <section className="space-y-2">
            <div className="flex items-center gap-2 font-semibold text-slate-100">
              <Sigma className="h-4 w-4 text-signal-sky" />
              <span>CLMM &amp; Rebalance Formulas</span>
            </div>

            <div className="space-y-2 font-mono text-[11px]">
              {Object.entries(mathAudit.formulas).map(([key, formula]) => (
                <div
                  key={key}
                  className="rounded-lg border border-terminal-border bg-terminal-bg p-2.5"
                >
                  <div className="mb-1 text-[10px] uppercase tracking-wider text-terminal-muted">
                    {key}
                  </div>
                  <div className="break-words text-slate-200">{formula}</div>
                </div>
              ))}
            </div>
          </section>

          {/* 3. Parameters & Benchmarks */}
          <section className="space-y-2">
            <h3 className="font-semibold text-slate-100">
              Verified Parameters &amp; Reference Benchmarks
            </h3>
            <div className="grid grid-cols-2 gap-2 font-mono text-[11px] tabular-nums">
              <div className="rounded border border-terminal-border bg-terminal-bg p-2.5">
                <div className="text-terminal-muted">Entry → Final Price</div>
                <div className="mt-0.5 text-slate-100">
                  {formatPrice(mathAudit.entryPrice)} →{" "}
                  {formatPrice(mathAudit.finalPrice)}
                </div>
              </div>
              <div className="rounded border border-terminal-border bg-terminal-bg p-2.5">
                <div className="text-terminal-muted">Initial Deposit Split</div>
                <div className="mt-0.5 text-slate-100">
                  {mathAudit.initialBaseSharePct.toFixed(1)}%{" "}
                  {pool?.baseSymbol ?? "Base"} /{" "}
                  {mathAudit.initialQuoteSharePct.toFixed(1)}%{" "}
                  {pool?.quoteSymbol ?? "Quote"}
                </div>
              </div>
              <div className="rounded border border-terminal-border bg-terminal-bg p-2.5">
                <div className="text-terminal-muted">Fee Tier / Slippage</div>
                <div className="mt-0.5 text-slate-100">
                  {formatBps(mathAudit.feeTierBps)} (
                  {feeTierIsOverridden
                    ? "Custom"
                    : pool?.feeTierSource === "onchain"
                      ? "On-Chain"
                      : pool?.feeTierSource === "api"
                        ? "API"
                        : "Default"}
                  ) · {formatBps(mathAudit.slippageBps)}
                </div>
              </div>
              <div className="rounded border border-terminal-border bg-terminal-bg p-2.5">
                <div className="text-terminal-muted">Conc / Active Liq / Trigger / Gas</div>
                <div className="mt-0.5 text-slate-100">
                  {mathAudit.concentrationMultiplier}x · {(mathAudit.activeLiquidityRatio * 100).toFixed(0)}% ·{" "}
                  {mathAudit.rebalanceTriggerHours}h · $
                  {mathAudit.solanaGasCostUsd.toFixed(3)}
                </div>
              </div>
              <div className="rounded border border-terminal-border bg-terminal-bg p-2.5">
                <div className="text-terminal-muted">Ref: 50/50 HODL</div>
                <div className="mt-0.5 text-slate-100">
                  {formatUsdCompact(mathAudit.benchmark5050FinalUsd)}
                </div>
              </div>
              <div className="rounded border border-terminal-border bg-terminal-bg p-2.5">
                <div className="text-terminal-muted">
                  Ref: 100% {pool?.baseSymbol ?? "Base"} HODL
                </div>
                <div className="mt-0.5 text-slate-100">
                  {formatUsdCompact(mathAudit.benchmark100BaseFinalUsd)}
                </div>
              </div>
            </div>
          </section>

          {/* 4. CoinGecko API Provenance */}
          <section className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold text-slate-100">
                <Database className="h-4 w-4 text-signal-amber" />
                <span>CoinGecko API Data Sources</span>
              </div>
              <a
                href={COINGECKO_ATTRIBUTION_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="font-mono text-[11px] text-signal-emerald hover:underline"
              >
                Powered by CoinGecko API
              </a>
            </div>

            <div className="space-y-2 font-mono text-[11px]">
              {provenanceRows.map((row) => (
                <div
                  key={row.label}
                  className="rounded-lg border border-terminal-border bg-terminal-bg p-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-slate-200">{row.label}</span>
                    <div className="flex items-center gap-1.5">
                      <span className="rounded border border-terminal-border bg-terminal-elevated px-1.5 py-0.5 text-[10px] uppercase text-signal-sky">
                        {row.meta?.mode}
                      </span>
                      {row.meta?.cached && (
                        <span className="rounded border border-terminal-border bg-terminal-elevated px-1.5 py-0.5 text-[10px] text-terminal-muted">
                          {row.meta.stale ? "Stale" : "Cached"}
                        </span>
                      )}
                      <span className="text-[10px] text-terminal-muted">
                        {formatTimestamp(row.meta?.fetchedAt)}
                      </span>
                    </div>
                  </div>
                  <div className="mt-1.5 space-y-0.5 text-[10px] text-terminal-muted">
                    {row.meta?.sourceEndpoints.map((ep) => (
                      <div key={ep} className="break-all">
                        GET {ep}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
