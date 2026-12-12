"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  Copy,
  Layers,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  ShieldQuestion,
  X,
} from "lucide-react";
import { COINGECKO_ATTRIBUTION_URL } from "@/lib/constants";
import type {
  NormalizedPool,
  ResponseMeta,
  TokenRiskSummary,
} from "@/lib/coingecko/types";
import {
  computePoolAgeDays,
  formatBps,
  formatPercent,
  formatPrice,
  formatTimestamp,
  formatUsdCompact,
  shortenAddress,
} from "@/lib/format";

export type ArenaSortKey = "volume24hUsd" | "tvlUsd" | "estDailyFeeToTvlPct";
export type SortDirection = "asc" | "desc";

interface PoolArenaTableProps {
  pools: NormalizedPool[];
  selectedPoolAddress: string | null;
  onSelectPool: (pool: NormalizedPool) => void;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  meta: ResponseMeta | null;
  riskByMint: Record<string, TokenRiskSummary | null>;
  riskLoadingByMint: Record<string, boolean>;
}

function getRiskAppearance(risk: TokenRiskSummary | null | undefined, loading: boolean) {
  if (loading) {
    return {
      label: "Checking...",
      badgeClass: "border-terminal-border bg-terminal-elevated text-terminal-muted animate-pulse",
      Icon: ShieldQuestion,
    };
  }
  if (!risk || risk.riskLevel === "unknown") {
    return {
      label: "Unknown",
      badgeClass: "border-terminal-border bg-terminal-elevated text-terminal-muted",
      Icon: ShieldQuestion,
    };
  }
  if (risk.riskLevel === "elevated") {
    return {
      label: "Elevated",
      badgeClass: "border-signal-rose/50 bg-signal-rose/10 text-signal-rose",
      Icon: ShieldAlert,
    };
  }
  if (risk.riskLevel === "moderate") {
    return {
      label: "Moderate",
      badgeClass: "border-signal-amber/50 bg-signal-amber/10 text-signal-amber",
      Icon: ShieldAlert,
    };
  }
  if (risk.riskLevel === "partial") {
    return {
      label: "Partial Data",
      badgeClass: "border-signal-amber/40 bg-signal-amber/10 text-signal-amber",
      Icon: ShieldQuestion,
    };
  }
  return {
    label: "Low Risk",
    badgeClass: "border-signal-emerald/50 bg-signal-emerald/10 text-signal-emerald",
    Icon: ShieldCheck,
  };
}

function FeeTierDisplay({ pool }: { pool: NormalizedPool }) {
  const isOnChain = pool.feeTierSource === "onchain";
  const isApi = pool.feeTierSource === "api";
  return (
    <div className="inline-flex items-center gap-1.5 font-mono tabular-nums">
      <span className="text-slate-100">{formatBps(pool.effectiveFeeTierBps)}</span>
      <span
        title={
          isOnChain
            ? "Decoded live from Solana pool state account"
            : isApi
              ? "Parsed from CoinGecko/pool metadata"
              : "Protocol default fee tier (editable in Simulation Controls)"
        }
        className={`rounded border px-1 py-0.5 text-[10px] uppercase ${
          isOnChain
            ? "border-signal-emerald/40 bg-signal-emerald/10 text-signal-emerald"
            : isApi
              ? "border-signal-sky/40 bg-signal-sky/10 text-signal-sky"
              : "border-terminal-border bg-terminal-elevated text-terminal-muted"
        }`}
      >
        {isOnChain ? "On-Chain" : isApi ? "API" : "Default"}
      </span>
    </div>
  );
}

function SortIcon({
  columnKey,
  sortKey,
  sortDir,
}: {
  columnKey: ArenaSortKey;
  sortKey: ArenaSortKey;
  sortDir: SortDirection;
}) {
  if (sortKey !== columnKey) {
    return <ArrowUpDown className="h-3 w-3 text-terminal-muted/70" />;
  }
  return sortDir === "desc" ? (
    <ArrowDown className="h-3 w-3 text-signal-emerald" />
  ) : (
    <ArrowUp className="h-3 w-3 text-signal-emerald" />
  );
}

export function PoolArenaTable({
  pools,
  selectedPoolAddress,
  onSelectPool,
  loading,
  error,
  onRetry,
  meta,
  riskByMint,
  riskLoadingByMint,
}: PoolArenaTableProps) {
  const [sortKey, setSortKey] = useState<ArenaSortKey>("volume24hUsd");
  const [sortDir, setSortDir] = useState<SortDirection>("desc");
  const [copiedAddress, setCopiedAddress] = useState<string | null>(null);
  const [inspectedRiskPoolAddr, setInspectedRiskPoolAddr] = useState<string | null>(null);

  const sortedPools = useMemo(() => {
    const copy = [...pools];
    copy.sort((a, b) => {
      const aVal = a[sortKey] ?? -1;
      const bVal = b[sortKey] ?? -1;
      return sortDir === "desc" ? bVal - aVal : aVal - bVal;
    });
    return copy;
  }, [pools, sortKey, sortDir]);

  const inspectedPool = useMemo(
    () => sortedPools.find((p) => p.address === inspectedRiskPoolAddr) ?? null,
    [sortedPools, inspectedRiskPoolAddr],
  );
  const inspectedRisk = inspectedPool
    ? riskByMint[inspectedPool.baseMint] ?? null
    : null;

  function toggleSort(key: ArenaSortKey) {
    if (sortKey === key) {
      setSortDir((prev) => (prev === "desc" ? "asc" : "desc"));
    } else {
      setSortKey(key);
      setSortDir("desc");
    }
  }

  async function handleCopyAddress(address: string) {
    try {
      await navigator.clipboard.writeText(address);
      setCopiedAddress(address);
      setTimeout(() => {
        setCopiedAddress((prev) => (prev === address ? null : prev));
      }, 1400);
    } catch {
      // Ignore clipboard failures on restricted contexts
    }
  }

  return (
    <section
      aria-label="Head-to-Head Pool Arena"
      className="rounded-xl border border-terminal-border bg-terminal-panel"
    >
      {/* Header Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-terminal-border px-4 py-3">
        <div className="flex items-center gap-2">
          <Layers className="h-4 w-4 text-signal-sky" />
          <h2 className="text-sm font-semibold text-slate-100">
            Head-to-Head Pool Arena
          </h2>
          {!loading && pools.length > 0 && (
            <span className="rounded border border-terminal-border bg-terminal-elevated px-1.5 py-0.5 font-mono text-[11px] text-terminal-muted">
              {pools.length} pools
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-terminal-muted">
          {meta && (
            <>
              <span className="uppercase text-slate-300">{meta.mode}</span>
              {meta.cached && (
                <span className="rounded border border-terminal-border bg-terminal-elevated px-1.5 py-0.5 text-[10px]">
                  {meta.stale ? "Stale Cache" : "Cached"}
                </span>
              )}
              <span>Updated {formatTimestamp(meta.fetchedAt)}</span>
              <a
                href={COINGECKO_ATTRIBUTION_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="text-signal-emerald hover:underline"
              >
                Data by CoinGecko API
              </a>
            </>
          )}
          <button
            type="button"
            onClick={onRetry}
            disabled={loading}
            className="inline-flex items-center gap-1 rounded border border-terminal-border bg-terminal-elevated px-2 py-1 text-[11px] text-slate-300 transition hover:border-slate-500 hover:text-slate-100 disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Loading Skeleton */}
      {loading && (
        <div className="space-y-2 p-4">
          {[0, 1, 2].map((idx) => (
            <div
              key={idx}
              className="h-14 animate-pulse rounded-lg border border-terminal-border/60 bg-terminal-elevated/60"
            />
          ))}
        </div>
      )}

      {/* Error State */}
      {!loading && error && (
        <div className="flex flex-col items-start justify-between gap-3 p-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-2.5 text-xs text-signal-rose">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-medium">Unable to load live pool data</p>
              <p className="mt-0.5 font-mono text-[11px] text-terminal-muted">
                {error}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onRetry}
            className="rounded-md border border-signal-rose/40 bg-signal-rose/10 px-3 py-1.5 font-mono text-xs text-signal-rose hover:bg-signal-rose/20"
          >
            Retry
          </button>
        </div>
      )}

      {/* Empty State */}
      {!loading && !error && sortedPools.length === 0 && (
        <div className="p-6 text-center text-xs text-terminal-muted">
          No active Raydium CLMM, Orca Whirlpools, or Meteora DLMM pools matched this query.
        </div>
      )}

      {/* Desktop Table (md+) */}
      {!loading && !error && sortedPools.length > 0 && (
        <>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-terminal-border bg-terminal-elevated/60 font-mono text-[11px] uppercase tracking-wider text-terminal-muted">
                  <th className="whitespace-nowrap px-4 py-2.5 font-medium">DEX Protocol</th>
                  <th className="whitespace-nowrap px-4 py-2.5 font-medium">Pool</th>
                  <th className="whitespace-nowrap px-4 py-2.5 font-medium">Base Price</th>
                  <th className="whitespace-nowrap px-4 py-2.5 font-medium">
                    <button
                      type="button"
                      onClick={() => toggleSort("tvlUsd")}
                      className="inline-flex items-center gap-1 hover:text-slate-100"
                    >
                      <span>TVL</span>
                      <SortIcon columnKey="tvlUsd" sortKey={sortKey} sortDir={sortDir} />
                    </button>
                  </th>
                  <th className="whitespace-nowrap px-4 py-2.5 font-medium">
                    <button
                      type="button"
                      onClick={() => toggleSort("volume24hUsd")}
                      className="inline-flex items-center gap-1 hover:text-slate-100"
                    >
                      <span>24h Volume</span>
                      <SortIcon
                        columnKey="volume24hUsd"
                        sortKey={sortKey}
                        sortDir={sortDir}
                      />
                    </button>
                  </th>
                  <th className="whitespace-nowrap px-4 py-2.5 font-medium">Fee Tier</th>
                  <th className="whitespace-nowrap px-4 py-2.5 font-medium">
                    <button
                      type="button"
                      onClick={() => toggleSort("estDailyFeeToTvlPct")}
                      className="inline-flex items-center gap-1 hover:text-slate-100"
                    >
                      <span>Est. Fee / TVL (24h)</span>
                      <SortIcon
                        columnKey="estDailyFeeToTvlPct"
                        sortKey={sortKey}
                        sortDir={sortDir}
                      />
                    </button>
                  </th>
                  <th className="whitespace-nowrap px-4 py-2.5 font-medium">Token Risk</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-terminal-border/70 text-xs">
                {sortedPools.map((pool) => {
                  const isSelected = pool.address === selectedPoolAddress;
                  const risk = riskByMint[pool.baseMint] ?? null;
                  const riskLoading = Boolean(riskLoadingByMint[pool.baseMint]);
                  const riskUi = getRiskAppearance(risk, riskLoading);
                  const RiskIcon = riskUi.Icon;

                  return (
                    <tr
                      key={pool.address}
                      onClick={() => onSelectPool(pool)}
                      className={`cursor-pointer transition ${
                        isSelected
                          ? "bg-signal-emerald/10 shadow-[inset_3px_0_0_0_#10B981]"
                          : "hover:bg-terminal-elevated/50"
                      }`}
                    >
                      <td className="whitespace-nowrap px-4 py-3">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-slate-100">{pool.dexName}</span>
                          {isSelected && (
                            <span className="rounded border border-signal-emerald/40 bg-signal-emerald/15 px-1.5 py-0.5 font-mono text-[10px] text-signal-emerald">
                              Selected
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-[11px] text-terminal-muted">
                          {pool.dexRawId}
                        </div>
                      </td>

                      <td className="whitespace-nowrap px-4 py-3">
                        <div className="flex items-center gap-1.5 font-medium text-slate-100">
                          <span>{pool.name}</span>
                          {pool.lowLiquidity && (
                            <span className="rounded border border-signal-amber/40 bg-signal-amber/10 px-1 py-0.5 font-mono text-[10px] text-signal-amber">
                              Low TVL
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[11px] text-terminal-muted">
                          <span>{shortenAddress(pool.address)}</span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleCopyAddress(pool.address);
                            }}
                            aria-label={`Copy pool address ${pool.address}`}
                            className="rounded p-0.5 hover:bg-terminal-elevated hover:text-slate-200"
                          >
                            {copiedAddress === pool.address ? (
                              <Check className="h-3 w-3 text-signal-emerald" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                          </button>
                        </div>
                      </td>

                      <td className="whitespace-nowrap px-4 py-3 font-mono text-slate-200 tabular-nums">
                        {formatPrice(pool.priceUsd)}
                      </td>

                      <td className="whitespace-nowrap px-4 py-3 font-mono text-slate-100 tabular-nums">
                        {formatUsdCompact(pool.tvlUsd)}
                      </td>

                      <td className="whitespace-nowrap px-4 py-3 font-mono font-medium text-slate-100 tabular-nums">
                        {formatUsdCompact(pool.volume24hUsd)}
                      </td>

                      <td className="whitespace-nowrap px-4 py-3">
                        <FeeTierDisplay pool={pool} />
                      </td>

                      <td className="whitespace-nowrap px-4 py-3 font-mono text-signal-emerald tabular-nums">
                        {formatPercent(pool.estDailyFeeToTvlPct, 3)}
                      </td>

                      <td className="whitespace-nowrap px-4 py-3">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setInspectedRiskPoolAddr((prev) =>
                              prev === pool.address ? null : pool.address,
                            );
                          }}
                          className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[11px] transition hover:brightness-110 ${riskUi.badgeClass}`}
                        >
                          <RiskIcon className="h-3 w-3" />
                          <span>{riskUi.label}</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Card View (< md) */}
          <div className="space-y-2.5 p-3 md:hidden">
            <div className="flex items-center justify-between gap-2 pb-1 font-mono text-[11px] text-terminal-muted">
              <span>Sort by:</span>
              <div className="flex gap-1.5">
                {(
                  [
                    ["volume24hUsd", "Volume"],
                    ["tvlUsd", "TVL"],
                    ["estDailyFeeToTvlPct", "Fee/TVL"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => toggleSort(key)}
                    className={`rounded border px-2 py-1 ${
                      sortKey === key
                        ? "border-signal-emerald/50 bg-signal-emerald/10 text-signal-emerald"
                        : "border-terminal-border bg-terminal-elevated text-terminal-muted"
                    }`}
                  >
                    {label} {sortKey === key ? (sortDir === "desc" ? "↓" : "↑") : ""}
                  </button>
                ))}
              </div>
            </div>

            {sortedPools.map((pool) => {
              const isSelected = pool.address === selectedPoolAddress;
              const risk = riskByMint[pool.baseMint] ?? null;
              const riskLoading = Boolean(riskLoadingByMint[pool.baseMint]);
              const riskUi = getRiskAppearance(risk, riskLoading);
              const RiskIcon = riskUi.Icon;

              return (
                <div
                  key={pool.address}
                  onClick={() => onSelectPool(pool)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSelectPool(pool);
                    }
                  }}
                  className={`rounded-lg border p-3 transition ${
                    isSelected
                      ? "border-signal-emerald/60 bg-signal-emerald/10"
                      : "border-terminal-border bg-terminal-bg"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-semibold text-slate-100">
                          {pool.dexName}
                        </span>
                        {isSelected && (
                          <span className="rounded border border-signal-emerald/40 bg-signal-emerald/15 px-1.5 py-0.5 font-mono text-[10px] text-signal-emerald">
                            Selected
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[11px] text-terminal-muted">
                        <span>{pool.name}</span>
                        <span>·</span>
                        <span>{shortenAddress(pool.address)}</span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setInspectedRiskPoolAddr((prev) =>
                          prev === pool.address ? null : pool.address,
                        );
                      }}
                      className={`inline-flex shrink-0 items-center gap-1 rounded border px-2 py-0.5 font-mono text-[11px] ${riskUi.badgeClass}`}
                    >
                      <RiskIcon className="h-3 w-3" />
                      <span>{riskUi.label}</span>
                    </button>
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-2 border-t border-terminal-border/70 pt-2.5 font-mono text-xs tabular-nums">
                    <div>
                      <div className="text-[10px] uppercase text-terminal-muted">TVL</div>
                      <div className="text-slate-100">{formatUsdCompact(pool.tvlUsd)}</div>
                    </div>
                    <div>
                      <div className="text-[10px] uppercase text-terminal-muted">24h Vol</div>
                      <div className="text-slate-100">{formatUsdCompact(pool.volume24hUsd)}</div>
                    </div>
                    <div>
                      <div className="text-[10px] uppercase text-terminal-muted">Fee Tier</div>
                      <FeeTierDisplay pool={pool} />
                    </div>
                    <div>
                      <div className="text-[10px] uppercase text-terminal-muted">
                        Est. Fee / TVL
                      </div>
                      <div className="text-signal-emerald">
                        {formatPercent(pool.estDailyFeeToTvlPct, 3)}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Expandable Token Risk Inspection Drawer */}
      {inspectedPool && (
        <div className="border-t border-terminal-border bg-terminal-elevated/50 px-4 py-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-slate-100">
                Token Safety Telemetry:{" "}
                {inspectedRisk?.symbol ?? inspectedPool.baseSymbol}
              </span>
              <span className="font-mono text-[11px] text-terminal-muted">
                ({shortenAddress(inspectedPool.baseMint, 6, 6)})
              </span>
            </div>
            <button
              type="button"
              onClick={() => setInspectedRiskPoolAddr(null)}
              aria-label="Close token risk details"
              className="rounded p-1 text-terminal-muted hover:bg-terminal-elevated hover:text-slate-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="mt-2.5 grid grid-cols-2 gap-3 font-mono text-[11px] sm:grid-cols-5">
            <div className="rounded border border-terminal-border bg-terminal-bg px-2.5 py-2">
              <div className="text-[10px] uppercase text-terminal-muted">GT Score</div>
              <div className="mt-0.5 text-slate-100">
                {inspectedRisk?.gtScore !== null && inspectedRisk?.gtScore !== undefined
                  ? `${inspectedRisk.gtScore.toFixed(1)} / 100`
                  : "—"}
              </div>
            </div>
            <div className="rounded border border-terminal-border bg-terminal-bg px-2.5 py-2">
              <div className="text-[10px] uppercase text-terminal-muted">Mint Auth</div>
              <div className="mt-0.5 capitalize text-slate-100">
                {inspectedRisk?.mintAuthority ?? "—"}
              </div>
            </div>
            <div className="rounded border border-terminal-border bg-terminal-bg px-2.5 py-2">
              <div className="text-[10px] uppercase text-terminal-muted">Freeze Auth</div>
              <div className="mt-0.5 capitalize text-slate-100">
                {inspectedRisk?.freezeAuthority ?? "—"}
              </div>
            </div>
            <div className="rounded border border-terminal-border bg-terminal-bg px-2.5 py-2">
              <div className="text-[10px] uppercase text-terminal-muted">Pool Age</div>
              <div className="mt-0.5 text-slate-100">
                {(() => {
                  const age = computePoolAgeDays(inspectedPool.poolCreatedAt);
                  return age !== null ? `${age} days` : "—";
                })()}
              </div>
            </div>
            <div className="rounded border border-terminal-border bg-terminal-bg px-2.5 py-2">
              <div className="text-[10px] uppercase text-terminal-muted">Top-10 Holders</div>
              <div className="mt-0.5 text-slate-100">
                {inspectedRisk?.topHoldersAvailable &&
                inspectedRisk.top10HolderPct !== null
                  ? `${inspectedRisk.top10HolderPct.toFixed(1)}%`
                  : "Pro Analyst plan"}
              </div>
            </div>
          </div>

          {inspectedRisk && inspectedRisk.flags.length > 0 && (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {inspectedRisk.flags.map((flag) => (
                <span
                  key={flag}
                  className="rounded border border-signal-amber/40 bg-signal-amber/10 px-2 py-0.5 font-mono text-[11px] text-signal-amber"
                >
                  {flag}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
