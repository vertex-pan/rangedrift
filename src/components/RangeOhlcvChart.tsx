"use client";

import { useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  RefreshCw,
} from "lucide-react";
import { COINGECKO_ATTRIBUTION_URL } from "@/lib/constants";
import type {
  NormalizedPool,
  OhlcvCandle,
  ResponseMeta,
} from "@/lib/coingecko/types";
import {
  formatPercent,
  formatPrice,
  formatTimestamp,
  formatUsdCompact,
} from "@/lib/format";
import type { VolatilityPresetsResult } from "@/lib/math/presets";
import type { RebalanceEvent, SimulationResult } from "@/lib/math/rebalance-sim";

interface RangeOhlcvChartProps {
  pool: NormalizedPool | null;
  candles: OhlcvCandle[];
  days: 7 | 14 | 30;
  onChangeDays: (days: 7 | 14 | 30) => void;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  meta: ResponseMeta | null;
  pMin: number | null;
  pMax: number | null;
  simulation: SimulationResult | null;
  volatility: VolatilityPresetsResult | null;
}

const SVG_WIDTH = 820;
const SVG_HEIGHT = 340;
const MARGIN = { top: 18, right: 86, bottom: 30, left: 12 };
const PLOT_W = SVG_WIDTH - MARGIN.left - MARGIN.right;
const PLOT_H = SVG_HEIGHT - MARGIN.top - MARGIN.bottom;

function formatShortDate(tsSeconds: number, days: 7 | 14 | 30): string {
  const d = new Date(tsSeconds * 1000);
  if (days === 7) {
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  }
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function formatTooltipDate(tsSeconds: number): string {
  const d = new Date(tsSeconds * 1000);
  return d.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function buildStepPath(
  values: Array<{ x: number; y: number }>,
): string {
  if (values.length === 0) return "";
  let d = `M ${values[0].x.toFixed(2)} ${values[0].y.toFixed(2)}`;
  for (let i = 1; i < values.length; i += 1) {
    const prev = values[i - 1];
    const curr = values[i];
    d += ` L ${curr.x.toFixed(2)} ${prev.y.toFixed(2)} L ${curr.x.toFixed(2)} ${curr.y.toFixed(2)}`;
  }
  return d;
}

export function RangeOhlcvChart({
  pool,
  candles,
  days,
  onChangeDays,
  loading,
  error,
  onRetry,
  meta,
  pMin,
  pMax,
  simulation,
  volatility,
}: RangeOhlcvChartProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [chartMode, setChartMode] = useState<"candles" | "line">("candles");
  const [showRebalanceBand, setShowRebalanceBand] = useState(true);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  const eventByIndex = useMemo(() => {
    const map = new Map<number, RebalanceEvent>();
    if (!simulation) return map;
    for (const ev of simulation.rebalanceEvents) {
      map.set(ev.candleIndex, ev);
    }
    return map;
  }, [simulation]);

  const geometry = useMemo(() => {
    if (candles.length === 0) return null;

    let rawMin = Infinity;
    let rawMax = -Infinity;
    for (const c of candles) {
      if (c.low < rawMin) rawMin = c.low;
      if (c.high > rawMax) rawMax = c.high;
    }

    if (!Number.isFinite(rawMin) || !Number.isFinite(rawMax) || rawMin <= 0) {
      return null;
    }

    let domainMin = rawMin;
    let domainMax = rawMax;

    if (pMin !== null && Number.isFinite(pMin) && pMin > 0) {
      domainMin = Math.min(domainMin, Math.max(pMin, rawMin * 0.45));
    }
    if (pMax !== null && Number.isFinite(pMax) && pMax > 0) {
      domainMax = Math.max(domainMax, Math.min(pMax, rawMax * 2.2));
    }

    if (simulation && showRebalanceBand) {
      for (const pt of simulation.series) {
        domainMin = Math.min(domainMin, Math.max(pt.activePMin, rawMin * 0.45));
        domainMax = Math.max(domainMax, Math.min(pt.activePMax, rawMax * 2.2));
      }
    }

    const span = domainMax - domainMin;
    const pad = span > 0 ? span * 0.08 : domainMax * 0.05;
    const yMin = Math.max(1e-12, domainMin - pad);
    const yMax = domainMax + pad;
    const ySpan = Math.max(1e-12, yMax - yMin);

    const n = candles.length;
    const xAt = (idx: number) =>
      n <= 1 ? MARGIN.left + PLOT_W / 2 : MARGIN.left + (idx / (n - 1)) * PLOT_W;
    const yAt = (price: number) =>
      MARGIN.top + (1 - (price - yMin) / ySpan) * PLOT_H;
    const clampY = (price: number) =>
      Math.min(MARGIN.top + PLOT_H, Math.max(MARGIN.top, yAt(price)));

    const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => {
      const price = yMin + (1 - t) * ySpan;
      return { price, y: MARGIN.top + t * PLOT_H };
    });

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

    const linePoints = candles
      .map((c, idx) => `${xAt(idx).toFixed(2)},${yAt(c.close).toFixed(2)}`)
      .join(" ");

    const envelopePoints =
      candles
        .map((c, idx) => `${xAt(idx).toFixed(2)},${yAt(c.high).toFixed(2)}`)
        .join(" ") +
      " " +
      [...candles]
        .reverse()
        .map(
          (c, revIdx) =>
            `${xAt(n - 1 - revIdx).toFixed(2)},${yAt(c.low).toFixed(2)}`,
        )
        .join(" ");

    const activeMinPath =
      simulation && simulation.series.length === n
        ? buildStepPath(
            simulation.series.map((pt, idx) => ({
              x: xAt(idx),
              y: clampY(pt.activePMin),
            })),
          )
        : "";
    const activeMaxPath =
      simulation && simulation.series.length === n
        ? buildStepPath(
            simulation.series.map((pt, idx) => ({
              x: xAt(idx),
              y: clampY(pt.activePMax),
            })),
          )
        : "";

    const candleBarWidth = Math.max(1.5, Math.min(7, (PLOT_W / Math.max(1, n)) * 0.62));

    return {
      yMin,
      yMax,
      xAt,
      yAt,
      clampY,
      yTicks,
      xTickIndices,
      linePoints,
      envelopePoints,
      activeMinPath,
      activeMaxPath,
      candleBarWidth,
    };
  }, [candles, pMin, pMax, simulation, showRebalanceBand]);

  function handlePointerUpdate(clientX: number) {
    const svg = svgRef.current;
    if (!svg || candles.length === 0) return;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return;

    const svgX = ((clientX - rect.left) / rect.width) * SVG_WIDTH;
    const rel = (svgX - MARGIN.left) / PLOT_W;
    const clamped = Math.min(1, Math.max(0, rel));
    const idx = Math.round(clamped * Math.max(0, candles.length - 1));
    setHoverIndex(idx);
  }

  const hoveredCandle =
    hoverIndex !== null && hoverIndex >= 0 && hoverIndex < candles.length
      ? candles[hoverIndex]
      : null;
  const hoveredEvent =
    hoverIndex !== null ? eventByIndex.get(hoverIndex) ?? null : null;

  const hoveredInRange =
    hoveredCandle && pMin !== null && pMax !== null
      ? hoveredCandle.close >= pMin && hoveredCandle.close <= pMax
      : null;

  const lazyTimeInRangePct =
    simulation?.strategies.lazyHold.timeInRangePct ?? null;
  const rebalanceCount = simulation?.rebalanceEvents.length ?? 0;

  return (
    <div className="flex flex-col rounded-xl border border-terminal-border bg-terminal-panel lg:col-span-8">
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-terminal-border px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <BarChart3 className="h-4 w-4 text-signal-emerald" />
          <h2 className="text-sm font-semibold text-slate-100">
            Historical OHLCV &amp; Active Range Zone
          </h2>
          {pool && (
            <span className="font-mono text-xs text-terminal-muted">
              {pool.name} · {pool.dexName}
            </span>
          )}
          {!loading &&
            candles.length > 0 &&
            candles.length < Math.floor(days * 24 * 0.85) && (
              <span
                title={`Returned ${candles.length} hourly candles out of ${days * 24} expected`}
                className="rounded border border-signal-amber/40 bg-signal-amber/10 px-2 py-0.5 font-mono text-[10px] text-signal-amber"
              >
                Partial data ({candles.length}h / {days * 24}h)
              </span>
            )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Candles / Line toggle */}
          <div className="flex items-center rounded-md border border-terminal-border bg-terminal-bg p-0.5 font-mono text-[11px]">
            {(["candles", "line"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setChartMode(mode)}
                className={`rounded px-2 py-1 capitalize transition ${
                  chartMode === mode
                    ? "bg-terminal-elevated text-slate-100"
                    : "text-terminal-muted hover:text-slate-200"
                }`}
              >
                {mode}
              </button>
            ))}
          </div>

          {/* Toggle Active Rebalance Stepped Band */}
          <button
            type="button"
            onClick={() => setShowRebalanceBand((prev) => !prev)}
            className={`rounded-md border px-2 py-1 font-mono text-[11px] transition ${
              showRebalanceBand
                ? "border-signal-sky/50 bg-signal-sky/10 text-signal-sky"
                : "border-terminal-border bg-terminal-bg text-terminal-muted hover:text-slate-200"
            }`}
          >
            Rebalance Band
          </button>

          {/* Timeframe Selector */}
          <div className="flex items-center rounded-md border border-terminal-border bg-terminal-bg p-0.5 font-mono text-xs">
            {([7, 14, 30] as const).map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => onChangeDays(tf)}
                className={`rounded px-2 py-1 transition ${
                  days === tf
                    ? "bg-signal-emerald/15 text-signal-emerald"
                    : "text-terminal-muted hover:text-slate-200"
                }`}
              >
                {tf}D
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Body: Loading / Error / Empty / SVG Chart */}
      <div className="relative flex-1 p-3 sm:p-4">
        {loading && (
          <div className="flex h-[320px] animate-pulse flex-col justify-between rounded-lg border border-terminal-border/60 bg-terminal-bg/70 p-4">
            <div className="h-3 w-48 rounded bg-terminal-elevated" />
            <div className="h-44 rounded bg-terminal-elevated/50" />
            <div className="h-3 w-64 rounded bg-terminal-elevated" />
          </div>
        )}

        {!loading && error && (
          <div className="flex h-[320px] flex-col items-center justify-center gap-3 rounded-lg border border-signal-rose/30 bg-terminal-bg p-6 text-center">
            <AlertTriangle className="h-6 w-6 text-signal-rose" />
            <div>
              <p className="text-sm font-medium text-signal-rose">
                Failed to load CoinGecko OHLCV candles
              </p>
              <p className="mt-1 font-mono text-xs text-terminal-muted">{error}</p>
            </div>
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-1.5 rounded-md border border-signal-rose/40 bg-signal-rose/10 px-3 py-1.5 font-mono text-xs text-signal-rose hover:bg-signal-rose/20"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Retry</span>
            </button>
          </div>
        )}

        {!loading && !error && (!pool || !geometry) && (
          <div className="flex h-[320px] flex-col items-center justify-center gap-2 rounded-lg border border-terminal-border bg-terminal-bg p-6 text-center">
            <BarChart3 className="h-6 w-6 text-terminal-muted" />
            <p className="text-sm font-medium text-slate-200">
              {pool ? "No OHLCV candles returned for this pool" : "Select a pool above"}
            </p>
            <p className="max-w-md text-xs text-terminal-muted">
              Choose a pool in the Head-to-Head Arena to load CoinGecko historical candles.
            </p>
          </div>
        )}

        {!loading && !error && pool && geometry && (
          <div className="relative">
            {/* Floating Hover Tooltip */}
            {hoveredCandle && hoverIndex !== null && (
              <div
                className={`pointer-events-none absolute top-2 z-10 w-60 rounded-lg border border-terminal-border bg-terminal-panel/95 p-2.5 font-mono text-[11px] shadow-lg backdrop-blur ${
                  hoverIndex > candles.length * 0.55 ? "left-3" : "right-24"
                }`}
              >
                <div className="mb-1.5 flex items-center justify-between border-b border-terminal-border/80 pb-1 text-slate-200">
                  <span>{formatTooltipDate(hoveredCandle.ts)}</span>
                  {hoveredInRange !== null && (
                    <span
                      className={
                        hoveredInRange ? "text-signal-emerald" : "text-signal-amber"
                      }
                    >
                      {hoveredInRange ? "In Range" : "Out"}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 tabular-nums text-terminal-muted">
                  <span>O: {formatPrice(hoveredCandle.open)}</span>
                  <span>H: {formatPrice(hoveredCandle.high)}</span>
                  <span>L: {formatPrice(hoveredCandle.low)}</span>
                  <span className="text-slate-100">
                    C: {formatPrice(hoveredCandle.close)}
                  </span>
                  <span className="col-span-2">
                    Vol: {formatUsdCompact(hoveredCandle.volume)}
                  </span>
                </div>
                {hoveredEvent && (
                  <div className="mt-1.5 border-t border-signal-rose/40 pt-1.5 text-signal-rose">
                    <div className="font-semibold">Rebalance Triggered</div>
                    <div>
                      Cost: {formatUsdCompact(hoveredEvent.totalCostUsd)} · New:{" "}
                      {formatPrice(hoveredEvent.newPMin)}–
                      {formatPrice(hoveredEvent.newPMax)}
                    </div>
                  </div>
                )}
              </div>
            )}

            <svg
              ref={svgRef}
              viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
              className="h-auto w-full select-none touch-pan-y"
              onPointerDown={(e) => handlePointerUpdate(e.clientX)}
              onPointerMove={(e) => handlePointerUpdate(e.clientX)}
              onPointerLeave={() => setHoverIndex(null)}
              role="img"
              aria-label={`OHLCV price chart for ${pool.name}`}
            >
              {/* Horizontal Grid + Right Price Labels */}
              {geometry.yTicks.map((tick, idx) => (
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
                    {formatPrice(tick.price)}
                  </text>
                </g>
              ))}

              {/* Stationary Lazy Hold [P_min, P_max] Zone */}
              {pMin !== null && pMax !== null && pMax > pMin && (
                <g>
                  <rect
                    x={MARGIN.left}
                    width={PLOT_W}
                    y={geometry.clampY(pMax)}
                    height={Math.max(
                      1,
                      geometry.clampY(pMin) - geometry.clampY(pMax),
                    )}
                    fill="rgba(16, 185, 129, 0.10)"
                  />
                  <line
                    x1={MARGIN.left}
                    x2={MARGIN.left + PLOT_W}
                    y1={geometry.clampY(pMax)}
                    y2={geometry.clampY(pMax)}
                    stroke="#10B981"
                    strokeDasharray="5 4"
                    strokeWidth={1.3}
                  />
                  <line
                    x1={MARGIN.left}
                    x2={MARGIN.left + PLOT_W}
                    y1={geometry.clampY(pMin)}
                    y2={geometry.clampY(pMin)}
                    stroke="#10B981"
                    strokeDasharray="5 4"
                    strokeWidth={1.3}
                  />
                  <rect
                    x={MARGIN.left + PLOT_W + 2}
                    y={geometry.clampY(pMax) - 8}
                    width={80}
                    height={16}
                    rx={3}
                    fill="#064E3B"
                    stroke="#10B981"
                    strokeWidth={0.8}
                  />
                  <text
                    x={MARGIN.left + PLOT_W + 6}
                    y={geometry.clampY(pMax) + 3.5}
                    fill="#A7F3D0"
                    fontSize="9.5"
                    fontFamily="var(--font-jetbrains-mono), monospace"
                  >
                    {formatPrice(pMax)}
                  </text>
                  <rect
                    x={MARGIN.left + PLOT_W + 2}
                    y={geometry.clampY(pMin) - 8}
                    width={80}
                    height={16}
                    rx={3}
                    fill="#064E3B"
                    stroke="#10B981"
                    strokeWidth={0.8}
                  />
                  <text
                    x={MARGIN.left + PLOT_W + 6}
                    y={geometry.clampY(pMin) + 3.5}
                    fill="#A7F3D0"
                    fontSize="9.5"
                    fontFamily="var(--font-jetbrains-mono), monospace"
                  >
                    {formatPrice(pMin)}
                  </text>
                </g>
              )}

              {/* Stepped Active Rebalance Band */}
              {showRebalanceBand &&
                simulation &&
                simulation.rebalanceEvents.length > 0 && (
                  <g opacity={0.85}>
                    <path
                      d={geometry.activeMaxPath}
                      fill="none"
                      stroke="#38BDF8"
                      strokeDasharray="3 3"
                      strokeWidth={1.2}
                    />
                    <path
                      d={geometry.activeMinPath}
                      fill="none"
                      stroke="#38BDF8"
                      strokeDasharray="3 3"
                      strokeWidth={1.2}
                    />
                  </g>
                )}

              {/* Price Series: Candles or Line + Envelope */}
              {chartMode === "line" ? (
                <g>
                  <polygon
                    points={geometry.envelopePoints}
                    fill="rgba(148, 163, 184, 0.14)"
                  />
                  <polyline
                    points={geometry.linePoints}
                    fill="none"
                    stroke="#E2E8F0"
                    strokeWidth={1.6}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                </g>
              ) : (
                <g>
                  {candles.map((c, idx) => {
                    const cx = geometry.xAt(idx);
                    const yHigh = geometry.yAt(c.high);
                    const yLow = geometry.yAt(c.low);
                    const yOpen = geometry.yAt(c.open);
                    const yClose = geometry.yAt(c.close);
                    const isUp = c.close >= c.open;
                    const color = isUp ? "#10B981" : "#F43F5E";
                    const bodyTop = Math.min(yOpen, yClose);
                    const bodyH = Math.max(1.2, Math.abs(yClose - yOpen));

                    return (
                      <g key={c.ts}>
                        <line
                          x1={cx}
                          x2={cx}
                          y1={yHigh}
                          y2={yLow}
                          stroke={color}
                          strokeWidth={1}
                          opacity={0.85}
                        />
                        <rect
                          x={cx - geometry.candleBarWidth / 2}
                          y={bodyTop}
                          width={geometry.candleBarWidth}
                          height={bodyH}
                          fill={color}
                          rx={0.5}
                        />
                      </g>
                    );
                  })}
                </g>
              )}

              {/* Rebalance Trigger Markers */}
              {simulation?.rebalanceEvents.map((ev) => (
                <g key={`${ev.ts}-${ev.candleIndex}`}>
                  <circle
                    cx={geometry.xAt(ev.candleIndex)}
                    cy={geometry.clampY(ev.price)}
                    r={5}
                    fill="#F43F5E"
                    stroke="#090B10"
                    strokeWidth={1.6}
                  />
                </g>
              ))}

              {/* Crosshair */}
              {hoveredCandle && hoverIndex !== null && (
                <g pointerEvents="none">
                  <line
                    x1={geometry.xAt(hoverIndex)}
                    x2={geometry.xAt(hoverIndex)}
                    y1={MARGIN.top}
                    y2={MARGIN.top + PLOT_H}
                    stroke="#64748B"
                    strokeDasharray="3 3"
                    strokeWidth={1}
                  />
                  <line
                    x1={MARGIN.left}
                    x2={MARGIN.left + PLOT_W}
                    y1={geometry.yAt(hoveredCandle.close)}
                    y2={geometry.yAt(hoveredCandle.close)}
                    stroke="#64748B"
                    strokeDasharray="3 3"
                    strokeWidth={1}
                  />
                  <circle
                    cx={geometry.xAt(hoverIndex)}
                    cy={geometry.yAt(hoveredCandle.close)}
                    r={3.5}
                    fill="#F8FAFC"
                  />
                </g>
              )}

              {/* X-Axis Dates */}
              {geometry.xTickIndices.map((idx) => (
                <text
                  key={idx}
                  x={geometry.xAt(idx)}
                  y={SVG_HEIGHT - 8}
                  textAnchor={
                    idx === 0
                      ? "start"
                      : idx === candles.length - 1
                        ? "end"
                        : "middle"
                  }
                  fill="#8B95A7"
                  fontSize="10"
                  fontFamily="var(--font-jetbrains-mono), monospace"
                >
                  {formatShortDate(candles[idx].ts, days)}
                </text>
              ))}
            </svg>
          </div>
        )}
      </div>

      {/* Bottom Telemetry & Legend Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-terminal-border px-4 py-2.5 font-mono text-[11px] text-terminal-muted">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-3 rounded-sm bg-signal-emerald/50" />
            <span>Lazy Range [P_min, P_max]</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-3 border-t border-dashed border-signal-sky" />
            <span>Active Rebalance Band</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-signal-rose" />
            <span>Rebalance Trigger ({rebalanceCount})</span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3 tabular-nums">
          <span>
            Ann. Vol:{" "}
            <strong className="text-slate-200">
              {volatility ? `${volatility.annualizedVolPct.toFixed(1)}%` : "—"}
            </strong>
          </span>
          <span>
            Lazy In-Range:{" "}
            <strong className="text-signal-emerald">
              {formatPercent(lazyTimeInRangePct, 1)}
            </strong>
          </span>
          {simulation && (
            <span
              className={`rounded border px-1.5 py-0.5 text-[10px] ${
                simulation.rebalanceTrapDetected
                  ? "border-signal-rose/40 bg-signal-rose/10 text-signal-rose"
                  : "border-terminal-border bg-terminal-elevated text-slate-300"
              }`}
            >
              {simulation.rebalanceTrapDetected
                ? `Trap Detected (${formatUsdCompact(simulation.rebalanceTrapDeltaUsd)})`
                : rebalanceCount === 0
                  ? "0 Rebalances"
                  : "Active Ahead"}
            </span>
          )}
          {meta && (
            <span className="hidden sm:inline">
              OHLCV: {formatTimestamp(meta.fetchedAt)}
            </span>
          )}
          <a
            href={COINGECKO_ATTRIBUTION_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="text-signal-emerald hover:underline"
          >
            OHLCV by CoinGecko API
          </a>
        </div>
      </div>
    </div>
  );
}
