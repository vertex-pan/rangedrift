"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CURATED_PAIRS } from "@/lib/constants";
import type {
  HealthApiResponse,
  NormalizedPool,
  OhlcvApiResponse,
  OhlcvCandle,
  PoolsApiResponse,
  ResponseMeta,
  TokenRiskApiResponse,
  TokenRiskSummary,
} from "@/lib/coingecko/types";
import {
  formatBps,
  formatPrice,
  formatQuotePrice,
  formatUsdCompact,
  shortenAddress,
} from "@/lib/format";
import { computeVolatilityPresets, type PresetId } from "@/lib/math/presets";
import { runRebalanceSimulation } from "@/lib/math/rebalance-sim";
import type { PoolTelemetryResponse } from "@/lib/solana/rpc";
import { CoinGeckoFooter } from "@/components/CoinGeckoFooter";
import { HeaderBar } from "@/components/HeaderBar";
import { InspectMathDrawer } from "@/components/InspectMathDrawer";
import { PairSelector } from "@/components/PairSelector";
import { PoolArenaTable } from "@/components/PoolArenaTable";
import { RangeOhlcvChart } from "@/components/RangeOhlcvChart";
import { SimulationControls } from "@/components/SimulationControls";
import { SolanaActionBar } from "@/components/SolanaActionBar";
import { StrategyVerdictPanel } from "@/components/StrategyVerdictPanel";

function formatApiError(status: number, body: { error?: string; retryAfterSeconds?: number }): string {
  if (status === 429) {
    const wait = body?.retryAfterSeconds
      ? ` (~${body.retryAfterSeconds}s)`
      : "";
    return `CoinGecko rate limit reached — please wait a few seconds${wait} and click Retry.`;
  }
  return body?.error || `Request failed (${status})`;
}

export function RangeDriftWorkspace() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const urlQuery = searchParams.get("query")?.trim() || "";
  const urlPairRaw = searchParams.get("pair")?.trim().toLowerCase() || "";
  const resolvedPairId = useMemo(() => {
    if (urlQuery) return null;
    const exists = CURATED_PAIRS.some((p) => p.id === urlPairRaw);
    return exists ? urlPairRaw : CURATED_PAIRS[0].id;
  }, [urlQuery, urlPairRaw]);

  const [health, setHealth] = useState<HealthApiResponse | null>(null);
  const [healthLoading, setHealthLoading] = useState(true);

  const [pools, setPools] = useState<NormalizedPool[]>([]);
  const [poolsMeta, setPoolsMeta] = useState<ResponseMeta | null>(null);
  const [poolsLoading, setPoolsLoading] = useState(true);
  const [poolsError, setPoolsError] = useState<string | null>(null);
  const [selectedPoolAddress, setSelectedPoolAddress] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const [riskByMint, setRiskByMint] = useState<Record<string, TokenRiskSummary | null>>({});
  const [riskMetaByMint, setRiskMetaByMint] = useState<Record<string, ResponseMeta | null>>({});
  const [riskLoadingByMint, setRiskLoadingByMint] = useState<Record<string, boolean>>({});
  const fetchedRiskMintsRef = useRef<Set<string>>(new Set());

  // OHLCV & Simulation Parameters
  const [days, setDays] = useState<7 | 14 | 30>(30);
  const [candles, setCandles] = useState<OhlcvCandle[]>([]);
  const [ohlcvMeta, setOhlcvMeta] = useState<ResponseMeta | null>(null);
  const [ohlcvLoading, setOhlcvLoading] = useState(false);
  const [ohlcvError, setOhlcvError] = useState<string | null>(null);
  const [ohlcvReloadNonce, setOhlcvReloadNonce] = useState(0);

  const [capitalUsd, setCapitalUsd] = useState(1000);
  const [pMin, setPMin] = useState<number | null>(null);
  const [pMax, setPMax] = useState<number | null>(null);
  const [activePreset, setActivePreset] = useState<PresetId | "custom">("balanced");
  const [rebalanceTriggerHours, setRebalanceTriggerHours] = useState(2);
  const [slippageBps, setSlippageBps] = useState(25);
  const [feeTierOverrideBps, setFeeTierOverrideBps] = useState<number | null>(null);
  const [activeLiquidityRatio, setActiveLiquidityRatio] = useState(1.0);
  const [solanaGasCostUsd, setSolanaGasCostUsd] = useState(0.02);
  const [gasOverriddenByUser, setGasOverriddenByUser] = useState(false);
  const gasOverriddenRef = useRef(false);
  useEffect(() => {
    gasOverriddenRef.current = gasOverriddenByUser;
  }, [gasOverriddenByUser]);

  // Inspect Math Drawer
  const [inspectMathOpen, setInspectMathOpen] = useState(false);

  // Live Solana RPC Telemetry
  const [telemetry, setTelemetry] = useState<PoolTelemetryResponse | null>(null);
  const [telemetryLoading, setTelemetryLoading] = useState(false);
  const [telemetryError, setTelemetryError] = useState<string | null>(null);
  const [telemetryNonce, setTelemetryNonce] = useState(0);

  useEffect(() => {
    if (!urlQuery && !urlPairRaw) {
      router.replace(`${pathname}?pair=${CURATED_PAIRS[0].id}`, { scroll: false });
    }
  }, [urlQuery, urlPairRaw, pathname, router]);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/health", { signal: controller.signal })
      .then((res) => (res.ok ? (res.json() as Promise<HealthApiResponse>) : null))
      .then((data) => {
        if (data) setHealth(data);
      })
      .catch(() => {})
      .finally(() => {
        setHealthLoading(false);
      });

    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const endpoint = urlQuery
      ? `/api/pools?query=${encodeURIComponent(urlQuery)}`
      : `/api/pools?pair=${encodeURIComponent(resolvedPairId ?? CURATED_PAIRS[0].id)}`;

    setPoolsLoading(true);
    setPoolsError(null);

    fetch(endpoint, { signal: controller.signal })
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok) {
          throw new Error(formatApiError(res.status, body));
        }
        return body as PoolsApiResponse;
      })
      .then((data) => {
        setPools(data.pools);
        setPoolsMeta(data.meta);
        setSelectedPoolAddress((prev) => {
          if (prev && data.pools.some((p) => p.address === prev)) {
            return prev;
          }
          return data.pools[0]?.address ?? null;
        });
      })
      .catch((err) => {
        if (err instanceof Error && err.name === "AbortError") return;
        setPools([]);
        setPoolsMeta(null);
        setSelectedPoolAddress(null);
        setPoolsError(
          err instanceof Error ? err.message : "Failed to fetch Solana pools",
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setPoolsLoading(false);
        }
      });

    return () => controller.abort();
  }, [urlQuery, resolvedPairId, reloadNonce]);

  useEffect(() => {
    if (pools.length === 0) return;

    const uniqueMints = Array.from(new Set(pools.map((p) => p.baseMint)));
    const mintsToFetch = uniqueMints.filter(
      (mint) => !fetchedRiskMintsRef.current.has(mint),
    );
    if (mintsToFetch.length === 0) return;

    const controller = new AbortController();

    for (const mint of mintsToFetch) {
      fetchedRiskMintsRef.current.add(mint);
      setRiskLoadingByMint((prev) => ({ ...prev, [mint]: true }));

      const matchingPool = pools.find((p) => p.baseMint === mint && p.poolCreatedAt);
      const createdParam = matchingPool?.poolCreatedAt
        ? `&poolCreatedAt=${encodeURIComponent(matchingPool.poolCreatedAt)}`
        : "";

      fetch(`/api/token-risk?mint=${encodeURIComponent(mint)}${createdParam}`, {
        signal: controller.signal,
      })
        .then(async (res) => {
          if (!res.ok) {
            fetchedRiskMintsRef.current.delete(mint);
            return null;
          }
          return (await res.json()) as TokenRiskApiResponse;
        })
        .then((data) => {
          if (data?.risk) {
            setRiskByMint((prev) => ({ ...prev, [mint]: data.risk }));
            setRiskMetaByMint((prev) => ({ ...prev, [mint]: data.meta }));
          }
        })
        .catch(() => {
          fetchedRiskMintsRef.current.delete(mint);
        })
        .finally(() => {
          setRiskLoadingByMint((prev) => ({ ...prev, [mint]: false }));
        });
    }

    return () => controller.abort();
  }, [pools]);

  useEffect(() => {
    setFeeTierOverrideBps(null);
  }, [selectedPoolAddress]);

  const selectedPool = useMemo(
    () => pools.find((p) => p.address === selectedPoolAddress) ?? null,
    [pools, selectedPoolAddress],
  );

  const selectedPoolInverted = Boolean(selectedPool?.isInverted);
  const isNonStableQuote = Boolean(
    selectedPool &&
      selectedPool.quoteSymbol !== "USDC" &&
      selectedPool.quoteSymbol !== "USDT",
  );

  useEffect(() => {
    if (!selectedPoolAddress) {
      setCandles([]);
      setOhlcvMeta(null);
      setOhlcvError(null);
      setOhlcvLoading(false);
      return;
    }

    const controller = new AbortController();
    setOhlcvLoading(true);
    setOhlcvError(null);

    const tokenQuery = selectedPoolInverted ? "&token=quote" : "";
    const currencyQuery = isNonStableQuote ? "&currency=token" : "";
    fetch(
      `/api/ohlcv?pool=${encodeURIComponent(selectedPoolAddress)}&days=${days}${tokenQuery}${currencyQuery}`,
      { signal: controller.signal },
    )
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok) {
          throw new Error(formatApiError(res.status, body));
        }
        return body as OhlcvApiResponse;
      })
      .then((data) => {
        setCandles(data.candles);
        setOhlcvMeta(data.meta);
      })
      .catch((err) => {
        if (err instanceof Error && err.name === "AbortError") return;
        setCandles([]);
        setOhlcvMeta(null);
        setOhlcvError(
          err instanceof Error ? err.message : "Failed to fetch OHLCV candles",
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setOhlcvLoading(false);
        }
      });

    return () => controller.abort();
  }, [selectedPoolAddress, selectedPoolInverted, isNonStableQuote, days, ohlcvReloadNonce]);

  // Fetch live Solana Mainnet RPC telemetry for selected pool
  useEffect(() => {
    if (!selectedPool) {
      setTelemetry(null);
      setTelemetryError(null);
      setTelemetryLoading(false);
      return;
    }

    const controller = new AbortController();
    setTelemetryLoading(true);
    setTelemetryError(null);

    fetch(
      `/api/solana/pool-telemetry?pool=${encodeURIComponent(
        selectedPool.address,
      )}&baseMint=${encodeURIComponent(selectedPool.baseMint)}`,
      { signal: controller.signal },
    )
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok) throw new Error(body?.error || `HTTP ${res.status}`);
        return body as PoolTelemetryResponse;
      })
      .then((data) => {
        setTelemetry(data);
        if (!gasOverriddenRef.current && data.estimatedRebalanceFeeUsd !== null) {
          setSolanaGasCostUsd(data.estimatedRebalanceFeeUsd);
        }
      })
      .catch((err) => {
        if (err instanceof Error && err.name === "AbortError") return;
        setTelemetry(null);
        setTelemetryError(
          err instanceof Error ? err.message : "Failed to fetch Solana RPC telemetry",
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setTelemetryLoading(false);
        }
      });

    return () => controller.abort();
  }, [selectedPool, telemetryNonce]);

  const gasIsLiveRpc =
    !gasOverriddenByUser && telemetry?.estimatedRebalanceFeeUsd !== null && telemetry?.estimatedRebalanceFeeUsd !== undefined;

  const handleResetGasToLive = useCallback(() => {
    setGasOverriddenByUser(false);
    if (telemetry?.estimatedRebalanceFeeUsd !== null && telemetry?.estimatedRebalanceFeeUsd !== undefined) {
      setSolanaGasCostUsd(telemetry.estimatedRebalanceFeeUsd);
    }
  }, [telemetry]);

  const entryPrice = candles.length >= 2 ? candles[0].close : null;

  const volatility = useMemo(() => {
    if (candles.length < 2 || !entryPrice || entryPrice <= 0) return null;
    return computeVolatilityPresets(candles, entryPrice);
  }, [candles, entryPrice]);

  useEffect(() => {
    if (!volatility) {
      setPMin(null);
      setPMax(null);
      return;
    }
    const balanced = volatility.presets.balanced;
    setPMin(balanced.pMin);
    setPMax(balanced.pMax);
    setActivePreset("balanced");
  }, [volatility]);

  const effectiveFeeTierBps =
    feeTierOverrideBps ?? selectedPool?.effectiveFeeTierBps ?? 25;

  const quotePriceUsd = useMemo(() => {
    if (!selectedPool || !isNonStableQuote) return 1;
    if (
      selectedPool.priceUsd &&
      selectedPool.priceUsd > 0 &&
      selectedPool.priceInQuote &&
      selectedPool.priceInQuote > 0
    ) {
      return selectedPool.priceUsd / selectedPool.priceInQuote;
    }
    return telemetry?.solPriceUsd && telemetry.solPriceUsd > 0
      ? telemetry.solPriceUsd
      : 1;
  }, [selectedPool, isNonStableQuote, telemetry]);

  const simulation = useMemo(() => {
    if (
      !selectedPool ||
      candles.length < 2 ||
      pMin === null ||
      pMax === null ||
      pMin <= 0 ||
      pMax <= pMin ||
      capitalUsd <= 0
    ) {
      return null;
    }
    try {
      return runRebalanceSimulation({
        candles,
        capitalUsd,
        pMin,
        pMax,
        poolTvlUsd: Math.max(1, selectedPool.tvlUsd),
        feeTierBps: effectiveFeeTierBps,
        activeLiquidityRatio,
        rebalanceTriggerHours,
        slippageBps,
        solanaGasCostUsd,
        quotePriceUsd,
      });
    } catch {
      return null;
    }
  }, [
    selectedPool,
    candles,
    capitalUsd,
    pMin,
    pMax,
    effectiveFeeTierBps,
    activeLiquidityRatio,
    rebalanceTriggerHours,
    slippageBps,
    solanaGasCostUsd,
    quotePriceUsd,
  ]);

  const handleSelectPair = useCallback(
    (pairId: string) => {
      setSelectedPoolAddress(null);
      router.replace(`${pathname}?pair=${encodeURIComponent(pairId)}`, {
        scroll: false,
      });
    },
    [pathname, router],
  );

  const handleSubmitCustomQuery = useCallback(
    (query: string) => {
      setSelectedPoolAddress(null);
      router.replace(`${pathname}?query=${encodeURIComponent(query)}`, {
        scroll: false,
      });
    },
    [pathname, router],
  );

  const handleClearCustomQuery = useCallback(() => {
    setSelectedPoolAddress(null);
    router.replace(`${pathname}?pair=${CURATED_PAIRS[0].id}`, { scroll: false });
  }, [pathname, router]);

  return (
    <div className="flex min-h-screen flex-col overflow-x-hidden bg-terminal-bg text-slate-100">
      <HeaderBar health={health} healthLoading={healthLoading} />

      <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-5 px-4 py-5 sm:px-6">
        <PairSelector
          activePairId={resolvedPairId}
          customQuery={urlQuery}
          loading={poolsLoading}
          onSelectPair={handleSelectPair}
          onSubmitCustomQuery={handleSubmitCustomQuery}
          onClearCustomQuery={handleClearCustomQuery}
        />

        <PoolArenaTable
          pools={pools}
          selectedPoolAddress={selectedPoolAddress}
          onSelectPool={(pool) => setSelectedPoolAddress(pool.address)}
          loading={poolsLoading}
          error={poolsError}
          onRetry={() => setReloadNonce((n) => n + 1)}
          meta={poolsMeta}
          riskByMint={riskByMint}
          riskLoadingByMint={riskLoadingByMint}
        />

        {selectedPool && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-signal-emerald/30 bg-signal-emerald/5 px-4 py-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded border border-signal-emerald/40 bg-signal-emerald/15 px-2 py-0.5 font-mono text-[11px] font-medium text-signal-emerald">
                Active Pool
              </span>
              <span className="font-semibold text-slate-100">
                {selectedPool.dexName} · {selectedPool.name}
              </span>
              <span className="font-mono text-terminal-muted">
                {shortenAddress(selectedPool.address, 6, 6)}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-4 font-mono text-[11px] tabular-nums">
              <div>
                <span className="text-terminal-muted">Price: </span>
                <span className="text-slate-100">{formatPrice(selectedPool.priceUsd)}</span>
                {selectedPool.priceInQuote !== null && (
                  <span className="ml-1 text-terminal-muted">
                    ({formatQuotePrice(selectedPool.priceInQuote)} {selectedPool.quoteSymbol})
                  </span>
                )}
              </div>
              <div>
                <span className="text-terminal-muted">TVL: </span>
                <span className="text-slate-100">{formatUsdCompact(selectedPool.tvlUsd)}</span>
              </div>
              <div>
                <span className="text-terminal-muted">Fee: </span>
                <span className="text-slate-100">
                  {formatBps(effectiveFeeTierBps)}
                </span>
              </div>
            </div>
          </div>
        )}

        <section
          aria-label="Simulation Workspace"
          className="grid grid-cols-1 gap-5 lg:grid-cols-12"
        >
          <RangeOhlcvChart
            pool={selectedPool}
            candles={candles}
            days={days}
            onChangeDays={setDays}
            loading={ohlcvLoading}
            error={ohlcvError}
            onRetry={() => setOhlcvReloadNonce((n) => n + 1)}
            meta={ohlcvMeta}
            pMin={pMin}
            pMax={pMax}
            simulation={simulation}
            volatility={volatility}
          />

          <SimulationControls
            pool={selectedPool}
            entryPrice={entryPrice}
            capitalUsd={capitalUsd}
            onChangeCapitalUsd={setCapitalUsd}
            pMin={pMin}
            pMax={pMax}
            onChangeRange={(nextMin, nextMax, presetId) => {
              setPMin(nextMin);
              setPMax(nextMax);
              setActivePreset(presetId);
            }}
            activePreset={activePreset}
            volatility={volatility}
            rebalanceTriggerHours={rebalanceTriggerHours}
            onChangeTriggerHours={setRebalanceTriggerHours}
            slippageBps={slippageBps}
            onChangeSlippageBps={setSlippageBps}
            feeTierBps={effectiveFeeTierBps}
            feeTierIsOverridden={feeTierOverrideBps !== null}
            onChangeFeeTierBps={setFeeTierOverrideBps}
            activeLiquidityRatio={activeLiquidityRatio}
            onChangeActiveLiquidityRatio={setActiveLiquidityRatio}
            solanaGasCostUsd={solanaGasCostUsd}
            onChangeSolanaGasCostUsd={(val) => {
              setGasOverriddenByUser(true);
              setSolanaGasCostUsd(val);
            }}
            gasIsLiveRpc={gasIsLiveRpc}
            onResetGasToLive={
              telemetry?.estimatedRebalanceFeeUsd !== null &&
              telemetry?.estimatedRebalanceFeeUsd !== undefined
                ? handleResetGasToLive
                : undefined
            }
          />
        </section>

        <StrategyVerdictPanel
          pool={selectedPool}
          capitalUsd={capitalUsd}
          days={days}
          simulation={simulation}
          loading={ohlcvLoading}
          onOpenInspectMath={() => setInspectMathOpen(true)}
        />

        <SolanaActionBar
          pool={selectedPool}
          days={days}
          pMin={pMin}
          pMax={pMax}
          simulation={simulation}
          telemetry={telemetry}
          telemetryLoading={telemetryLoading}
          telemetryError={telemetryError}
          onRefreshTelemetry={() => setTelemetryNonce((n) => n + 1)}
          onApplyCapitalUsd={(usd) => setCapitalUsd(usd)}
          gasIsLiveRpc={gasIsLiveRpc}
          onResetGasToLive={handleResetGasToLive}
        />
      </main>

      <InspectMathDrawer
        open={inspectMathOpen}
        onClose={() => setInspectMathOpen(false)}
        pool={selectedPool}
        capitalUsd={capitalUsd}
        days={days}
        feeTierIsOverridden={feeTierOverrideBps !== null}
        simulation={simulation}
        poolsMeta={poolsMeta}
        ohlcvMeta={ohlcvMeta}
        riskMeta={selectedPool ? (riskMetaByMint[selectedPool.baseMint] ?? null) : null}
      />

      <CoinGeckoFooter />
    </div>
  );
}
