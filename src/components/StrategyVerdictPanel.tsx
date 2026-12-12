"use client";

import { useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Award,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Info,
  Trophy,
} from "lucide-react";
import type { NormalizedPool } from "@/lib/coingecko/types";
import { formatPercent, formatPrice, formatUsdCompact } from "@/lib/format";
import type { SimulationResult, StrategyMetrics } from "@/lib/math/rebalance-sim";

interface StrategyVerdictPanelProps {
  pool: NormalizedPool | null;
  capitalUsd: number;
  days: 7 | 14 | 30;
  simulation: SimulationResult | null;
  loading: boolean;
  onOpenInspectMath: () => void;
}

const SVG_W = 820;
const SVG_H = 260;
const MARGIN = { top: 16, right: 78, bottom: 28, left: 14 };
const PLOT_W = SVG_W - MARGIN.left - MARGIN.right;
const PLOT_H = SVG_H - MARGIN.top - MARGIN.bottom;

function formatSignedUsd(value: number): string {
  if (!Number.isFinite(value)) return "—";
  const prefix = value > 0 ? "+" : value < 0 ? "-" : "";
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${prefix}$${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 10_000) return `${prefix}$${(abs / 1_000).toFixed(1)}K`;
  return `${prefix}$${abs.toFixed(2)}`;
}

function formatSignedPct(value: number): string {
  if (!Number.isFinite(value)) return "—";
  const prefix = value > 0 ? "+" : "";
  return `${prefix}${value.toFixed(2)}%`;
}

function formatShortDate(tsSeconds: number): string {
  return new Date(tsSeconds * 1000).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}

function formatEventDateTime(tsSeconds: number): string {
  return new Date(tsSeconds * 1000).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function getCardStyling(id: StrategyMetrics["id"], isWinner: boolean) {
  if (id === "active_rebalance") {
    return {
      borderClass: isWinner ? "border-signal-emerald/60" : "border-signal-rose/40",
      dotClass: "bg-signal-rose",
    };
  }
  if (id === "lazy_hold") {
    return {
      borderClass: isWinner ? "border-signal-emerald/60" : "border-signal-sky/40",
      dotClass: "bg-signal-sky",
    };
  }
  return {
    borderClass: isWinner ? "border-signal-emerald/60" : "border-terminal-border",
    dotClass: "bg-slate-400",
  };
}

export function StrategyVerdictPanel({
  pool,
  capitalUsd,
  days,
  simulation,
  loading,
  onOpenInspectMath,
}: StrategyVerdictPanelProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [unitMode, setUnitMode] = useState<"usd" | "pct">("usd");
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [ledgerOpen, setLedgerOpen] = useState(false);

  const chartGeometry = useMemo(() => {
    if (!simulation || simulation.series.length === 0) return null;

    const series = simulation.series;
    const toDisplayVal = (usd: number) =>
      unitMode === "usd" ? usd : ((usd - capitalUsd) / capitalUsd) * 100;

    let minVal = unitMode === "usd" ? capitalUsd : 0;
    let maxVal = unitMode === "usd" ? capitalUsd : 0;

    for (const pt of series) {
      const vals = [
        toDisplayVal(pt.activeRebalanceUsd),
        toDisplayVal(pt.lazyHoldUsd),
        toDisplayVal(pt.hodlUsd),
      ];
      for (const v of vals) {
        if (v < minVal) minVal = v;
        if (v > maxVal) maxVal = v;
      }
    }

    const rawSpan = maxVal - minVal;
    const pad =
      rawSpan > 0
        ? rawSpan * 0.1
        : unitMode === "usd"
          ? Math.max(10, capitalUsd * 0.02)
          : 2;

    const yMin = minVal - pad;
    const yMax = maxVal + pad;
    const ySpan = Math.max(1e-9, yMax - yMin);

    const n = series.length;
    const xAt = (idx: number) =>
      n <= 1 ? MARGIN.left + PLOT_W / 2 : MARGIN.left + (idx / (n - 1)) * PLOT_W;
    const yAt = (val: number) =>
      MARGIN.top + (1 - (val - yMin) / ySpan) * PLOT_H;

    const activePts = series
      .map(
        (pt, idx) =>
          `${xAt(idx).toFixed(2)},${yAt(toDisplayVal(pt.activeRebalanceUsd)).toFixed(2)}`,
      )
      .join(" ");
    const lazyPts = series
      .map(
        (pt, idx) =>
          `${xAt(idx).toFixed(2)},${yAt(toDisplayVal(pt.lazyHoldUsd)).toFixed(2)}`,
      )
      .join(" ");
    const hodlPts = series
      .map(
        (pt, idx) =>
          `${xAt(idx).toFixed(2)},${yAt(toDisplayVal(pt.hodlUsd)).toFixed(2)}`,
      )
      .join(" ");

    const baselineVal = unitMode === "usd" ? capitalUsd : 0;
    const baselineY = yAt(baselineVal);

    const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => ({
      val: yMin + (1 - t) * ySpan,
      y: MARGIN.top + t * PLOT_H,
    }));

    const xTickIndices =
      n <= 1
        ? [0]
        : Array.from(
            new Set([
              0,
              Math.floor((n - 1) * 0.25),
              Math.floor((n - 1) * 0.5),
              Math.floor((n - 1) * 0.75),
              n - 1,
            ]),
          );

    const rebalanceIndices = series
      .map((pt, idx) => (pt.rebalanced ? idx : -1))
      .filter((idx) => idx >= 0);

    return {
      xAt,
      yAt,
      toDisplayVal,
      activePts,
      lazyPts,
      hodlPts,
      baselineY,
      yTicks,
      xTickIndices,
      rebalanceIndices,
    };
  }, [simulation, unitMode, capitalUsd]);

  function handlePointerUpdate(clientX: number) {
    const svg = svgRef.current;
    if (!svg || !simulation || simulation.series.length === 0) return;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgX = ((clientX - rect.left) / rect.width) * SVG_W;
    const rel = (svgX - MARGIN.left) / PLOT_W;
    const clamped = Math.min(1, Math.max(0, rel));
    const idx = Math.round(clamped * Math.max(0, simulation.series.length - 1));
    setHoverIdx(idx);
  }

  const hoveredPoint =
    simulation && hoverIdx !== null && hoverIdx < simulation.series.length
      ? simulation.series[hoverIdx]
      : null;

  const strategyList = simulation
    ? [
        simulation.strategies.activeRebalance,
        simulation.strategies.lazyHold,
        simulation.strategies.hodl,
      ]
    : [];

  return (
    <section
      aria-label="3-Strategy Verdict Panel"
      className="rounded-xl border border-terminal-border bg-terminal-panel p-4 sm:p-5"
    >
      {/* Header Row */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-100">
            3-Strategy Verdict: The Rebalance Trap Replay
          </h2>
          <p className="text-xs text-terminal-muted">
            {pool && simulation
              ? `${days}D replay for ${pool.name} (${pool.dexName}) · Starting capital ${formatUsdCompact(capitalUsd)}`
              : "Side-by-side historical replay of Net PnL, fees earned, and realized IL leakage"}
          </p>
          {pool &&
            pool.quoteSymbol !== "USDC" &&
            pool.quoteSymbol !== "USDT" && (
              <p className="mt-1 font-mono text-[10px] text-signal-emerald/90">
                Quote-denominated ({pool.quoteSymbol}) range &amp; IL replay · PnL converted to USD at current {pool.quoteSymbol} price.
              </p>
            )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-md border border-terminal-border bg-terminal-bg p-0.5 font-mono text-[11px]">
            <button
              type="button"
              onClick={() => setUnitMode("usd")}
              className={`rounded px-2.5 py-1 transition ${
                unitMode === "usd"
                  ? "bg-terminal-elevated text-slate-100"
                  : "text-terminal-muted hover:text-slate-200"
              }`}
            >
              USD ($)
            </button>
            <button
              type="button"
              onClick={() => setUnitMode("pct")}
              className={`rounded px-2.5 py-1 transition ${
                unitMode === "pct"
                  ? "bg-terminal-elevated text-slate-100"
                  : "text-terminal-muted hover:text-slate-200"
              }`}
            >
              Return (%)
            </button>
          </div>

          <button
            type="button"
            disabled={!simulation}
            onClick={onOpenInspectMath}
            className="inline-flex items-center gap-1.5 rounded-md border border-signal-sky/40 bg-signal-sky/10 px-3 py-1.5 font-mono text-xs font-medium text-signal-sky transition hover:bg-signal-sky/20 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span>Inspect Math &amp; Data Sources</span>
          </button>
        </div>
      </div>

      {/* Loading / Empty */}
      {loading && (
        <div className="space-y-3">
          <div className="h-14 animate-pulse rounded-lg border border-terminal-border/60 bg-terminal-bg/60" />
          <div className="h-56 animate-pulse rounded-lg border border-terminal-border/60 bg-terminal-bg/60" />
        </div>
      )}

      {!loading && !simulation && (
        <div className="rounded-lg border border-terminal-border bg-terminal-bg p-6 text-center text-xs text-terminal-muted">
          Waiting for live CoinGecko pool and OHLCV data to compute the 3-strategy replay.
        </div>
      )}

      {!loading && simulation && chartGeometry && (
        <div className="space-y-5">
          {/* Verdict Callout Banner */}
          {simulation.rebalanceTrapDetected ? (
            <div className="flex flex-col justify-between gap-2 rounded-lg border border-signal-rose/40 bg-signal-rose/10 px-4 py-3 sm:flex-row sm:items-center">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-signal-rose" />
                <div className="text-xs">
                  <p className="font-semibold text-rose-200">
                    Rebalance Trap Detected — Active Rebalance trailed Lazy Hold by{" "}
                    <span className="font-mono">
                      {formatUsdCompact(Math.abs(simulation.rebalanceTrapDeltaUsd))}
                    </span>
                  </p>
                  <p className="mt-0.5 text-rose-200/80">
                    Triggering {simulation.rebalanceEvents.length} range shift
                    {simulation.rebalanceEvents.length === 1 ? "" : "s"} leaked{" "}
                    <span className="font-mono">
                      {formatUsdCompact(
                        simulation.strategies.activeRebalance.rebalanceCostUsd,
                      )}
                    </span>{" "}
                    in swap fees, slippage, and Solana gas while locking in IL.
                  </p>
                </div>
              </div>
              <span className="shrink-0 self-start rounded border border-signal-rose/40 bg-terminal-bg/70 px-2.5 py-1 font-mono text-[11px] text-signal-rose sm:self-center">
                Winner: {simulation.strategies[simulation.winner === "active_rebalance" ? "activeRebalance" : simulation.winner === "lazy_hold" ? "lazyHold" : "hodl"].label}
              </span>
            </div>
          ) : simulation.rebalanceEvents.length === 0 ? (
            <div className="flex flex-col justify-between gap-2 rounded-lg border border-signal-sky/40 bg-signal-sky/10 px-4 py-3 sm:flex-row sm:items-center">
              <div className="flex items-start gap-2.5 text-xs">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-signal-sky" />
                <div>
                  <p className="font-semibold text-sky-100">
                    Zero Rebalance Triggers in This Window
                  </p>
                  <p className="mt-0.5 text-sky-200/80">
                    Price stayed inside your range (or exited shorter than the{" "}
                    {simulation.mathAudit.rebalanceTriggerHours}h debounce), so Active Rebalance
                    matched Lazy Hold at{" "}
                    <span className="font-mono">
                      {formatSignedUsd(simulation.strategies.lazyHold.netPnlUsd)}
                    </span>
                    . Tighten the range to stress-test rebalance whipsaws.
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-col justify-between gap-2 rounded-lg border border-signal-emerald/40 bg-signal-emerald/10 px-4 py-3 sm:flex-row sm:items-center">
              <div className="flex items-start gap-2.5 text-xs">
                <Trophy className="mt-0.5 h-4 w-4 shrink-0 text-signal-emerald" />
                <div>
                  <p className="font-semibold text-emerald-100">
                    Active Rebalance Outperformed Lazy Hold by{" "}
                    <span className="font-mono">
                      {formatSignedUsd(simulation.rebalanceTrapDeltaUsd)}
                    </span>
                  </p>
                  <p className="mt-0.5 text-emerald-200/80">
                    Across {simulation.rebalanceEvents.length} rebalance
                    {simulation.rebalanceEvents.length === 1 ? "" : "s"}, captured fees outweighed{" "}
                    <span className="font-mono">
                      {formatUsdCompact(
                        simulation.strategies.activeRebalance.rebalanceCostUsd,
                      )}
                    </span>{" "}
                    in switching costs.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* 3-Curve Equity SVG Chart */}
          <div className="relative rounded-lg border border-terminal-border bg-terminal-bg p-3">
            {hoveredPoint && hoverIdx !== null && (
              <div
                className={`pointer-events-none absolute top-3 z-10 w-60 rounded-lg border border-terminal-border bg-terminal-panel/95 p-2.5 font-mono text-[11px] shadow-lg backdrop-blur ${
                  hoverIdx > simulation.series.length * 0.55 ? "left-4" : "right-24"
                }`}
              >
                <div className="mb-1.5 flex items-center justify-between border-b border-terminal-border/80 pb-1 text-slate-200">
                  <span>{formatEventDateTime(hoveredPoint.ts)}</span>
                  <span className="text-terminal-muted">
                    {formatPrice(hoveredPoint.price)}
                  </span>
                </div>
                <div className="space-y-1 tabular-nums">
                  <div className="flex justify-between">
                    <span className="text-signal-rose">Active Rebalance</span>
                    <span className="text-slate-100">
                      {formatUsdCompact(hoveredPoint.activeRebalanceUsd)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-signal-sky">Lazy Hold</span>
                    <span className="text-slate-100">
                      {formatUsdCompact(hoveredPoint.lazyHoldUsd)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Pure HODL</span>
                    <span className="text-slate-100">
                      {formatUsdCompact(hoveredPoint.hodlUsd)}
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-terminal-border/70 pt-1 text-[10px]">
                    <span className="text-terminal-muted">Active − Lazy</span>
                    <span
                      className={
                        hoveredPoint.activeRebalanceUsd - hoveredPoint.lazyHoldUsd < 0
                          ? "text-signal-rose"
                          : "text-signal-emerald"
                      }
                    >
                      {formatSignedUsd(
                        hoveredPoint.activeRebalanceUsd - hoveredPoint.lazyHoldUsd,
                      )}
                    </span>
                  </div>
                </div>
              </div>
            )}

            <svg
              ref={svgRef}
              viewBox={`0 0 ${SVG_W} ${SVG_H}`}
              className="h-auto w-full select-none touch-pan-y"
              onPointerDown={(e) => handlePointerUpdate(e.clientX)}
              onPointerMove={(e) => handlePointerUpdate(e.clientX)}
              onPointerLeave={() => setHoverIdx(null)}
              role="img"
              aria-label="3-Strategy equity comparison chart"
            >
              {/* Grid */}
              {chartGeometry.yTicks.map((tick, idx) => (
                <g key={idx}>
                  <line
                    x1={MARGIN.left}
                    x2={MARGIN.left + PLOT_W}
                    y1={tick.y}
                    y2={tick.y}
                    stroke="#222938"
                    strokeDasharray="2 4"
                    strokeWidth={1}
                  />
                  <text
                    x={MARGIN.left + PLOT_W + 6}
                    y={tick.y + 3.5}
                    fill="#8B95A7"
                    fontSize="10"
                    fontFamily="var(--font-jetbrains-mono), monospace"
                  >
                    {unitMode === "usd"
                      ? formatUsdCompact(tick.val)
                      : formatSignedPct(tick.val)}
                  </text>
                </g>
              ))}

              {/* Initial Capital Baseline */}
              <line
                x1={MARGIN.left}
                x2={MARGIN.left + PLOT_W}
                y1={chartGeometry.baselineY}
                y2={chartGeometry.baselineY}
                stroke="#475569"
                strokeDasharray="4 4"
                strokeWidth={1}
              />

              {/* Pure HODL */}
              <polyline
                points={chartGeometry.hodlPts}
                fill="none"
                stroke="#94A3B8"
                strokeDasharray="4 3"
                strokeWidth={1.6}
                strokeLinejoin="round"
              />

              {/* Lazy Hold */}
              <polyline
                points={chartGeometry.lazyPts}
                fill="none"
                stroke="#38BDF8"
                strokeWidth={2}
                strokeLinejoin="round"
              />

              {/* Active Rebalance */}
              <polyline
                points={chartGeometry.activePts}
                fill="none"
                stroke="#F43F5E"
                strokeWidth={2}
                strokeLinejoin="round"
              />

              {/* Rebalance dots on Active curve */}
              {chartGeometry.rebalanceIndices.map((idx) => (
                <circle
                  key={idx}
                  cx={chartGeometry.xAt(idx)}
                  cy={chartGeometry.yAt(
                    chartGeometry.toDisplayVal(
                      simulation.series[idx].activeRebalanceUsd,
                    ),
                  )}
                  r={4}
                  fill="#F43F5E"
                  stroke="#090B10"
                  strokeWidth={1.4}
                />
              ))}

              {/* Hover Crosshair */}
              {hoveredPoint && hoverIdx !== null && (
                <line
                  x1={chartGeometry.xAt(hoverIdx)}
                  x2={chartGeometry.xAt(hoverIdx)}
                  y1={MARGIN.top}
                  y2={MARGIN.top + PLOT_H}
                  stroke="#64748B"
                  strokeDasharray="3 3"
                  strokeWidth={1}
                />
              )}

              {/* X-Axis Dates */}
              {chartGeometry.xTickIndices.map((idx) => (
                <text
                  key={idx}
                  x={chartGeometry.xAt(idx)}
                  y={SVG_H - 7}
                  textAnchor={
                    idx === 0
                      ? "start"
                      : idx === simulation.series.length - 1
                        ? "end"
                        : "middle"
                  }
                  fill="#8B95A7"
                  fontSize="10"
                  fontFamily="var(--font-jetbrains-mono), monospace"
                >
                  {formatShortDate(simulation.series[idx].ts)}
                </text>
              ))}
            </svg>

            <div className="mt-2 flex flex-wrap items-center gap-4 border-t border-terminal-border/70 pt-2 font-mono text-[11px] text-terminal-muted">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-0.5 w-3.5 bg-signal-rose" />
                <span>Active Rebalance</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-0.5 w-3.5 bg-signal-sky" />
                <span>Lazy Hold</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-0.5 w-3.5 border-t border-dashed border-slate-400" />
                <span>Pure HODL (initial x₀ + y₀)</span>
              </span>
            </div>
          </div>

          {/* 3 Strategy Breakdown Cards */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {strategyList.map((strat) => {
              const isWinner = simulation.winner === strat.id;
              const style = getCardStyling(strat.id, isWinner);

              return (
                <div
                  key={strat.id}
                  className={`rounded-lg border ${style.borderClass} bg-terminal-bg p-4`}
                >
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className={`h-2.5 w-2.5 rounded-full ${style.dotClass}`} />
                      <h3 className="text-sm font-semibold text-slate-100">
                        {strat.label}
                      </h3>
                    </div>
                    {isWinner && (
                      <span className="inline-flex items-center gap-1 rounded border border-signal-emerald/50 bg-signal-emerald/15 px-2 py-0.5 font-mono text-[10px] font-medium text-signal-emerald">
                        <Award className="h-3 w-3" />
                        Winner
                      </span>
                    )}
                  </div>

                  <div className="mb-3 flex items-baseline justify-between font-mono tabular-nums">
                    <span className="text-lg font-semibold text-slate-100">
                      {formatUsdCompact(strat.finalValueUsd)}
                    </span>
                    <span
                      className={`text-xs font-medium ${
                        strat.netPnlUsd >= 0
                          ? "text-signal-emerald"
                          : "text-signal-rose"
                      }`}
                    >
                      {formatSignedUsd(strat.netPnlUsd)} ({formatSignedPct(strat.netPnlPct)})
                    </span>
                  </div>

                  <div className="space-y-1.5 border-t border-terminal-border/80 pt-3 font-mono text-xs tabular-nums">
                    <div className="flex justify-between">
                      <span className="text-terminal-muted">Fees Earned</span>
                      <span className="text-signal-emerald">
                        {formatSignedUsd(strat.feesEarnedUsd)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-terminal-muted">Impermanent Loss</span>
                      <span
                        className={
                          strat.impermanentLossUsd < 0
                            ? "text-signal-amber"
                            : "text-slate-300"
                        }
                      >
                        {formatSignedUsd(strat.impermanentLossUsd)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-terminal-muted">Rebalance Cost</span>
                      <span
                        className={
                          strat.rebalanceCostUsd > 0
                            ? "text-signal-rose"
                            : "text-slate-300"
                        }
                      >
                        {strat.rebalanceCostUsd > 0
                          ? `-${formatUsdCompact(strat.rebalanceCostUsd)}`
                          : "$0.00"}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-terminal-muted">Rebalances / In-Range</span>
                      <span className="text-slate-200">
                        {strat.id === "hodl"
                          ? "N/A"
                          : `${strat.rebalanceCount}x · ${formatPercent(strat.timeInRangePct, 1)}`}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-terminal-muted">Est. Breakeven</span>
                      <span className="text-slate-200">
                        {strat.id === "hodl"
                          ? "N/A"
                          : strat.breakevenDays === null
                            ? "—"
                            : strat.breakevenDays === 0
                              ? "Covered"
                              : `${strat.breakevenDays.toFixed(1)}d`}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Collapsible Rebalance Event Ledger */}
          <div className="rounded-lg border border-terminal-border bg-terminal-bg">
            <button
              type="button"
              onClick={() => setLedgerOpen((prev) => !prev)}
              className="flex w-full items-center justify-between px-4 py-2.5 text-left font-mono text-xs text-slate-200 hover:bg-terminal-elevated/40"
            >
              <span>
                Rebalance Event Ledger ({simulation.rebalanceEvents.length} events)
              </span>
              {ledgerOpen ? (
                <ChevronUp className="h-4 w-4 text-terminal-muted" />
              ) : (
                <ChevronDown className="h-4 w-4 text-terminal-muted" />
              )}
            </button>

            {ledgerOpen && (
              <div className="border-t border-terminal-border">
                {simulation.rebalanceEvents.length === 0 ? (
                  <p className="p-4 font-mono text-xs text-terminal-muted">
                    No rebalance events triggered under current range &amp; debounce rules.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left font-mono text-[11px] tabular-nums">
                      <thead>
                        <tr className="border-b border-terminal-border bg-terminal-elevated/50 uppercase text-terminal-muted">
                          <th className="px-3 py-2">#</th>
                          <th className="px-3 py-2">Time</th>
                          <th className="px-3 py-2">Trigger Price</th>
                          <th className="px-3 py-2">Old Range</th>
                          <th className="px-3 py-2">New Range</th>
                          <th className="px-3 py-2">Swap Vol</th>
                          <th className="px-3 py-2">Swap + Gas</th>
                          <th className="px-3 py-2">Realized IL</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-terminal-border/60">
                        {simulation.rebalanceEvents.map((ev, idx) => (
                          <tr key={`${ev.ts}-${ev.candleIndex}`}>
                            <td className="px-3 py-2 text-terminal-muted">{idx + 1}</td>
                            <td className="whitespace-nowrap px-3 py-2 text-slate-200">
                              {formatEventDateTime(ev.ts)}
                            </td>
                            <td className="whitespace-nowrap px-3 py-2 text-slate-100">
                              {formatPrice(ev.price)}
                            </td>
                            <td className="whitespace-nowrap px-3 py-2 text-terminal-muted">
                              {formatPrice(ev.oldPMin)} – {formatPrice(ev.oldPMax)}
                            </td>
                            <td className="whitespace-nowrap px-3 py-2 text-signal-sky">
                              {formatPrice(ev.newPMin)} – {formatPrice(ev.newPMax)}
                            </td>
                            <td className="whitespace-nowrap px-3 py-2 text-slate-200">
                              {formatUsdCompact(ev.swapVolumeUsd)}
                            </td>
                            <td className="whitespace-nowrap px-3 py-2 text-signal-rose">
                              -{formatUsdCompact(ev.totalCostUsd)}
                            </td>
                            <td
                              className={`whitespace-nowrap px-3 py-2 ${
                                ev.realizedIlDeltaUsd < 0
                                  ? "text-signal-amber"
                                  : "text-slate-300"
                              }`}
                            >
                              {formatSignedUsd(ev.realizedIlDeltaUsd)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
