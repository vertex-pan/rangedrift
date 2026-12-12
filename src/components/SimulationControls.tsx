"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronUp, RotateCcw, SlidersHorizontal } from "lucide-react";
import type { NormalizedPool } from "@/lib/coingecko/types";
import { formatBps, formatPrice, formatUsdCompact } from "@/lib/format";
import { computeInitialPosition } from "@/lib/math/clmm";
import type { PresetId, VolatilityPresetsResult } from "@/lib/math/presets";

interface SimulationControlsProps {
  pool: NormalizedPool | null;
  entryPrice: number | null;
  capitalUsd: number;
  onChangeCapitalUsd: (value: number) => void;
  pMin: number | null;
  pMax: number | null;
  onChangeRange: (nextMin: number, nextMax: number, presetId: PresetId | "custom") => void;
  activePreset: PresetId | "custom";
  volatility: VolatilityPresetsResult | null;
  rebalanceTriggerHours: number;
  onChangeTriggerHours: (hours: number) => void;
  slippageBps: number;
  onChangeSlippageBps: (bps: number) => void;
  feeTierBps: number;
  feeTierIsOverridden: boolean;
  onChangeFeeTierBps: (bps: number | null) => void;
  activeLiquidityRatio: number;
  onChangeActiveLiquidityRatio: (ratio: number) => void;
  solanaGasCostUsd: number;
  onChangeSolanaGasCostUsd: (usd: number) => void;
  gasIsLiveRpc?: boolean;
  onResetGasToLive?: () => void;
}

const CAPITAL_CHIPS = [500, 1000, 5000, 10000] as const;

function formatNumericInput(val: number | null): string {
  if (val === null || !Number.isFinite(val) || val <= 0) return "";
  if (val >= 100) return val.toFixed(2);
  if (val >= 1) return val.toFixed(4);
  if (val >= 0.01) return val.toFixed(5);
  return Number(val.toPrecision(5)).toString();
}

export function SimulationControls({
  pool,
  entryPrice,
  capitalUsd,
  onChangeCapitalUsd,
  pMin,
  pMax,
  onChangeRange,
  activePreset,
  volatility,
  rebalanceTriggerHours,
  onChangeTriggerHours,
  slippageBps,
  onChangeSlippageBps,
  feeTierBps,
  feeTierIsOverridden,
  onChangeFeeTierBps,
  activeLiquidityRatio,
  onChangeActiveLiquidityRatio,
  solanaGasCostUsd,
  onChangeSolanaGasCostUsd,
  gasIsLiveRpc = false,
  onResetGasToLive,
}: SimulationControlsProps) {
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [capitalText, setCapitalText] = useState(String(capitalUsd));
  const [minText, setMinText] = useState("");
  const [maxText, setMaxText] = useState("");

  useEffect(() => {
    setCapitalText(String(capitalUsd));
  }, [capitalUsd]);

  useEffect(() => {
    setMinText(formatNumericInput(pMin));
  }, [pMin]);

  useEffect(() => {
    setMaxText(formatNumericInput(pMax));
  }, [pMax]);

  const lowerPctActual = useMemo(() => {
    if (!entryPrice || !pMin || entryPrice <= 0) return -15;
    return Math.round(((pMin - entryPrice) / entryPrice) * 1000) / 10;
  }, [entryPrice, pMin]);

  const upperPctActual = useMemo(() => {
    if (!entryPrice || !pMax || entryPrice <= 0) return 15;
    return Math.round(((pMax - entryPrice) / entryPrice) * 1000) / 10;
  }, [entryPrice, pMax]);

  const lowerPctOffset = Math.min(-1, Math.max(-70, Math.round(lowerPctActual * 2) / 2));
  const upperPctOffset = Math.max(1, Math.min(150, Math.round(upperPctActual * 2) / 2));

  const depositSplit = useMemo(() => {
    if (
      !entryPrice ||
      !pMin ||
      !pMax ||
      pMin <= 0 ||
      pMax <= pMin ||
      capitalUsd <= 0
    ) {
      return null;
    }
    return computeInitialPosition(capitalUsd, entryPrice, pMin, pMax);
  }, [capitalUsd, entryPrice, pMin, pMax]);

  function handleLowerSlider(pct: number) {
    if (!entryPrice || !pMax) return;
    const nextMin = Math.min(pMax * 0.985, entryPrice * (1 + pct / 100));
    if (nextMin > 0 && nextMin < pMax) {
      onChangeRange(nextMin, pMax, "custom");
    }
  }

  function handleUpperSlider(pct: number) {
    if (!entryPrice || !pMin) return;
    const nextMax = Math.max(pMin * 1.015, entryPrice * (1 + pct / 100));
    if (nextMax > pMin) {
      onChangeRange(pMin, nextMax, "custom");
    }
  }

  function commitMinInput() {
    const parsed = Number(minText);
    if (Number.isFinite(parsed) && parsed > 0 && pMax !== null && parsed < pMax) {
      onChangeRange(parsed, pMax, "custom");
    } else {
      setMinText(formatNumericInput(pMin));
    }
  }

  function commitMaxInput() {
    const parsed = Number(maxText);
    if (Number.isFinite(parsed) && pMin !== null && parsed > pMin) {
      onChangeRange(pMin, parsed, "custom");
    } else {
      setMaxText(formatNumericInput(pMax));
    }
  }

  const controlsReady = Boolean(pool && entryPrice && pMin && pMax);

  return (
    <aside className="flex flex-col rounded-xl border border-terminal-border bg-terminal-panel lg:col-span-4">
      <div className="flex items-center justify-between border-b border-terminal-border px-4 py-3">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4 text-signal-amber" />
          <h2 className="text-sm font-semibold text-slate-100">
            Simulation Controls
          </h2>
        </div>
        {entryPrice && (
          <span className="font-mono text-[11px] text-terminal-muted">
            Entry P₀: {formatPrice(entryPrice)}
          </span>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-4 p-4 text-xs">
        {/* Position Capital */}
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label
              htmlFor="capital-usd-input"
              className="font-mono text-[11px] uppercase tracking-wider text-terminal-muted"
            >
              Position Capital (USD)
            </label>
            <span className="font-mono text-[11px] text-slate-300 tabular-nums">
              {formatUsdCompact(capitalUsd)}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <input
              id="capital-usd-input"
              type="text"
              inputMode="decimal"
              value={capitalText}
              onChange={(e) => {
                const raw = e.target.value;
                setCapitalText(raw);
                const v = Number(raw);
                if (raw.trim() !== "" && Number.isFinite(v) && v > 0) {
                  onChangeCapitalUsd(v);
                }
              }}
              onBlur={() => {
                const v = Number(capitalText);
                if (!Number.isFinite(v) || v <= 0) {
                  setCapitalText(String(capitalUsd));
                }
              }}
              className="w-full rounded-md border border-terminal-border bg-terminal-bg px-3 py-1.5 font-mono text-xs text-slate-100 tabular-nums focus:border-signal-emerald/60 focus:outline-none"
            />
          </div>

          <div className="mt-2 grid grid-cols-4 gap-1.5">
            {CAPITAL_CHIPS.map((amt) => (
              <button
                key={amt}
                type="button"
                onClick={() => onChangeCapitalUsd(amt)}
                className={`rounded border py-1 font-mono text-[11px] transition ${
                  capitalUsd === amt
                    ? "border-signal-emerald/50 bg-signal-emerald/15 text-signal-emerald"
                    : "border-terminal-border bg-terminal-elevated text-terminal-muted hover:text-slate-200"
                }`}
              >
                ${amt >= 1000 ? `${amt / 1000}K` : amt}
              </button>
            ))}
          </div>
        </div>

        {/* Volatility Presets */}
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <span className="font-mono text-[11px] uppercase tracking-wider text-terminal-muted">
              Volatility Range Presets
            </span>
            {activePreset === "custom" && (
              <span className="rounded border border-signal-amber/40 bg-signal-amber/10 px-1.5 py-0.5 font-mono text-[10px] text-signal-amber">
                Custom
              </span>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2">
            {(["tight", "balanced", "wide"] as const).map((presetKey) => {
              const preset = volatility?.presets[presetKey];
              const isSelected = activePreset === presetKey;
              return (
                <button
                  key={presetKey}
                  type="button"
                  disabled={!preset}
                  onClick={() => {
                    if (preset) {
                      onChangeRange(preset.pMin, preset.pMax, preset.id);
                    }
                  }}
                  className={`rounded-md border px-2 py-2 text-center font-mono transition disabled:cursor-not-allowed disabled:opacity-50 ${
                    isSelected
                      ? "border-signal-emerald/60 bg-signal-emerald/15 text-signal-emerald"
                      : "border-terminal-border bg-terminal-elevated text-slate-300 hover:border-slate-500"
                  }`}
                >
                  <div className="text-xs font-medium capitalize">{presetKey}</div>
                  <div className="mt-0.5 text-[10px] text-terminal-muted">
                    {preset ? `±${preset.halfWidthPct.toFixed(1)}%` : "—"}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Dual Sliders + Exact Bounds */}
        <div className="space-y-3 rounded-lg border border-terminal-border bg-terminal-bg p-3">
          <div>
            <div className="mb-1 flex items-center justify-between font-mono text-[11px]">
              <span className="text-terminal-muted">Lower Bound (P_min)</span>
              <span className="text-signal-emerald tabular-nums">
                {lowerPctActual > 0 ? `+${lowerPctActual}` : lowerPctActual}% vs P₀
              </span>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="range"
                min={-70}
                max={-1}
                step={0.5}
                disabled={!controlsReady}
                value={lowerPctOffset}
                onChange={(e) => handleLowerSlider(Number(e.target.value))}
                aria-label="Lower bound percentage offset"
                className="h-1.5 w-full cursor-pointer accent-emerald-500 disabled:opacity-40"
              />
              <input
                type="text"
                disabled={!controlsReady}
                value={minText}
                onChange={(e) => setMinText(e.target.value)}
                onBlur={commitMinInput}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commitMinInput();
                }}
                aria-label="Exact P_min value"
                className="w-24 shrink-0 rounded border border-terminal-border bg-terminal-panel px-2 py-1 text-right font-mono text-xs text-slate-100 tabular-nums focus:border-signal-emerald/60 focus:outline-none disabled:opacity-40"
              />
            </div>
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between font-mono text-[11px]">
              <span className="text-terminal-muted">Upper Bound (P_max)</span>
              <span className="text-signal-emerald tabular-nums">
                {upperPctActual >= 0 ? `+${upperPctActual}` : upperPctActual}% vs P₀
              </span>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="range"
                min={1}
                max={150}
                step={0.5}
                disabled={!controlsReady}
                value={upperPctOffset}
                onChange={(e) => handleUpperSlider(Number(e.target.value))}
                aria-label="Upper bound percentage offset"
                className="h-1.5 w-full cursor-pointer accent-emerald-500 disabled:opacity-40"
              />
              <input
                type="text"
                disabled={!controlsReady}
                value={maxText}
                onChange={(e) => setMaxText(e.target.value)}
                onBlur={commitMaxInput}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commitMaxInput();
                }}
                aria-label="Exact P_max value"
                className="w-24 shrink-0 rounded border border-terminal-border bg-terminal-panel px-2 py-1 text-right font-mono text-xs text-slate-100 tabular-nums focus:border-signal-emerald/60 focus:outline-none disabled:opacity-40"
              />
            </div>
          </div>
        </div>

        {/* Initial Deposit Split */}
        <div className="rounded-lg border border-terminal-border bg-terminal-bg p-3">
          <div className="mb-1.5 flex items-center justify-between font-mono text-[11px]">
            <span className="uppercase tracking-wider text-terminal-muted">
              Initial Deposit Split
            </span>
            <span className="text-slate-300 tabular-nums">
              {depositSplit
                ? `${depositSplit.baseSharePct.toFixed(0)}% / ${depositSplit.quoteSharePct.toFixed(0)}%`
                : "—"}
            </span>
          </div>
          <div className="flex h-2 w-full overflow-hidden rounded-full bg-terminal-elevated">
            <div
              className="bg-signal-emerald transition-all"
              style={{ width: `${depositSplit?.baseSharePct ?? 50}%` }}
            />
            <div
              className="bg-signal-sky transition-all"
              style={{ width: `${depositSplit?.quoteSharePct ?? 50}%` }}
            />
          </div>
          {depositSplit && pool && (
            <div className="mt-2 flex justify-between font-mono text-[11px] tabular-nums text-terminal-muted">
              <span>
                {pool.baseSymbol}:{" "}
                <strong className="text-slate-200">
                  {formatUsdCompact(
                    (capitalUsd * depositSplit.baseSharePct) / 100,
                  )}
                </strong>
              </span>
              <span>
                {pool.quoteSymbol}:{" "}
                <strong className="text-slate-200">
                  {formatUsdCompact(depositSplit.quoteUsd)}
                </strong>
              </span>
            </div>
          )}
        </div>

        {/* Collapsible Advanced Rules */}
        <div className="rounded-lg border border-terminal-border bg-terminal-bg">
          <button
            type="button"
            onClick={() => setAdvancedOpen((prev) => !prev)}
            className="flex w-full items-center justify-between px-3 py-2.5 text-left font-mono text-[11px] uppercase tracking-wider text-slate-200 hover:bg-terminal-elevated/40"
          >
            <span>Advanced Rebalance &amp; Fee Rules</span>
            {advancedOpen ? (
              <ChevronUp className="h-3.5 w-3.5 text-terminal-muted" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 text-terminal-muted" />
            )}
          </button>

          {advancedOpen && (
            <div className="space-y-3 border-t border-terminal-border p-3 font-mono text-[11px]">
              {/* Trigger Hours */}
              <div>
                <div className="mb-1 flex justify-between text-terminal-muted">
                  <span>Out-of-Range Trigger</span>
                  <span className="text-slate-100">{rebalanceTriggerHours}h</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={24}
                  step={1}
                  value={rebalanceTriggerHours}
                  onChange={(e) => onChangeTriggerHours(Number(e.target.value))}
                  className="h-1.5 w-full cursor-pointer accent-amber-500"
                />
              </div>

              {/* Slippage */}
              <div>
                <div className="mb-1 flex justify-between text-terminal-muted">
                  <span>Swap Slippage per Rebalance</span>
                  <span className="text-slate-100">{formatBps(slippageBps)}</span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={200}
                  step={5}
                  value={slippageBps}
                  onChange={(e) => onChangeSlippageBps(Number(e.target.value))}
                  className="h-1.5 w-full cursor-pointer accent-amber-500"
                />
              </div>

              {/* Pool Fee Tier Override */}
              <div>
                <div className="mb-1 flex items-center justify-between text-terminal-muted">
                  <span>
                    Pool Fee Tier (bps) ·{" "}
                    <span className="text-slate-300">
                      {feeTierIsOverridden
                        ? "Custom"
                        : pool?.feeTierSource === "onchain"
                          ? "On-Chain"
                          : pool?.feeTierSource === "api"
                            ? "API"
                            : "Default"}
                    </span>
                  </span>
                  {feeTierIsOverridden && (
                    <button
                      type="button"
                      onClick={() => onChangeFeeTierBps(null)}
                      className="inline-flex items-center gap-1 text-signal-sky hover:underline"
                    >
                      <RotateCcw className="h-2.5 w-2.5" />
                      <span>Reset</span>
                    </button>
                  )}
                </div>
                <input
                  type="number"
                  min={1}
                  max={500}
                  step={1}
                  value={feeTierBps}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (Number.isFinite(v) && v >= 0 && v <= 500) {
                      onChangeFeeTierBps(v);
                    }
                  }}
                  className="w-full rounded border border-terminal-border bg-terminal-panel px-2.5 py-1 text-xs text-slate-100 tabular-nums focus:border-signal-amber/60 focus:outline-none"
                />
              </div>

              {/* Active Liquidity Ratio */}
              <div>
                <div className="mb-1 flex justify-between text-terminal-muted">
                  <span>Active Liquidity Factor</span>
                  <span className="text-slate-100">
                    {(activeLiquidityRatio * 100).toFixed(0)}% TVL
                  </span>
                </div>
                <input
                  type="range"
                  min={0.1}
                  max={1.0}
                  step={0.05}
                  value={activeLiquidityRatio}
                  onChange={(e) =>
                    onChangeActiveLiquidityRatio(Number(e.target.value))
                  }
                  className="h-1.5 w-full cursor-pointer accent-amber-500"
                />
              </div>

              {/* Solana Gas */}
              <div>
                <div className="mb-1 flex items-center justify-between text-terminal-muted">
                  <span>
                    Solana Tx + Priority Fee ($) ·{" "}
                    <span
                      className={
                        gasIsLiveRpc ? "text-signal-emerald" : "text-slate-300"
                      }
                    >
                      {gasIsLiveRpc ? "Live RPC" : "Custom"}
                    </span>
                  </span>
                  <div className="flex items-center gap-2">
                    {!gasIsLiveRpc && onResetGasToLive && (
                      <button
                        type="button"
                        onClick={onResetGasToLive}
                        className="inline-flex items-center gap-1 text-signal-sky hover:underline"
                      >
                        <RotateCcw className="h-2.5 w-2.5" />
                        <span>Live</span>
                      </button>
                    )}
                    <span className="text-slate-100">
                      ${solanaGasCostUsd.toFixed(4)}
                    </span>
                  </div>
                </div>
                <input
                  type="number"
                  min={0}
                  max={5}
                  step={0.001}
                  value={solanaGasCostUsd}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (Number.isFinite(v) && v >= 0 && v <= 5) {
                      onChangeSolanaGasCostUsd(v);
                    }
                  }}
                  className="w-full rounded border border-terminal-border bg-terminal-panel px-2.5 py-1 text-xs text-slate-100 tabular-nums focus:border-signal-amber/60 focus:outline-none"
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
