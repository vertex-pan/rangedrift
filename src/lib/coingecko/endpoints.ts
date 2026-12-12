import {
  CACHE_TTL_MS,
  CURATED_MIN_TVL_USD,
  CURATED_PAIRS,
  MAX_POOLS_PER_DEX,
  SOLANA_MINTS,
} from "@/lib/constants";
import { CoinGeckoClientError, fetchOnchainJson } from "@/lib/coingecko/client";
import { fetchOnChainPoolFeeBpsMap } from "@/lib/solana/rpc";
import {
  buildTokenRiskSummary,
  isValidSolanaAddress,
  normalizeAuthority,
  normalizeOhlcvList,
  normalizePoolItem,
  selectArenaPools,
} from "@/lib/coingecko/normalize";
import type {
  NormalizedPool,
  OhlcvApiResponse,
  PoolsApiResponse,
  RawOhlcvResponse,
  RawPoolItem,
  RawPoolListResponse,
  RawSinglePoolResponse,
  RawTokenInfoResponse,
  RawTopHoldersResponse,
  TokenRiskApiResponse,
} from "@/lib/coingecko/types";

async function enrichPoolsWithOnChainFees(
  pools: NormalizedPool[],
): Promise<NormalizedPool[]> {
  if (pools.length === 0) return pools;
  const feeMap = await fetchOnChainPoolFeeBpsMap(pools.map((p) => p.address));
  if (feeMap.size === 0) return pools;

  return pools.map((pool) => {
    const onChainFeeBps = feeMap.get(pool.address);
    if (onChainFeeBps === undefined) return pool;
    const estDailyFeeToTvlPct =
      pool.tvlUsd > 0
        ? ((pool.volume24hUsd * (onChainFeeBps / 10_000)) / pool.tvlUsd) * 100
        : null;
    return {
      ...pool,
      apiFeeTierBps: onChainFeeBps,
      effectiveFeeTierBps: onChainFeeBps,
      feeTierSource: "onchain",
      estDailyFeeToTvlPct,
    };
  });
}

export async function fetchPoolsForCuratedPair(
  pairId: string,
): Promise<PoolsApiResponse> {
  const pair = CURATED_PAIRS.find((item) => item.id === pairId.toLowerCase());
  if (!pair) {
    throw new CoinGeckoClientError(`Unknown curated pair: ${pairId}`, 400);
  }

  const searchQuery = `${pair.baseSymbol} ${pair.quoteSymbol}`;
  const primaryMint =
    pair.baseMint === SOLANA_MINTS.SOL ? pair.quoteMint : pair.baseMint;

  const searchPath = `/search/pools?query=${encodeURIComponent(searchQuery)}&network=solana&page=1`;
  const tokenPoolsPath = `/networks/solana/tokens/${primaryMint}/pools?page=1`;

  const [searchRes, tokenPoolsRes] = await Promise.all([
    fetchOnchainJson<RawPoolListResponse>(searchPath, CACHE_TTL_MS.pools),
    fetchOnchainJson<RawPoolListResponse>(tokenPoolsPath, CACHE_TTL_MS.pools),
  ]);

  const rawItems: RawPoolItem[] = [
    ...(searchRes.data?.data ?? []),
    ...(tokenPoolsRes.data?.data ?? []),
  ];

  const normalized = rawItems
    .map((item) => normalizePoolItem(item, pair.baseMint, pair.quoteMint))
    .filter((pool): pool is NormalizedPool => pool !== null);

  const selected = selectArenaPools(normalized, {
    minTvlUsd: CURATED_MIN_TVL_USD,
    maxPerDex: MAX_POOLS_PER_DEX,
  });
  const pools = await enrichPoolsWithOnChainFees(selected);

  return {
    query: pair.label,
    pairId: pair.id,
    pools,
    meta: {
      mode: searchRes.mode,
      sourceEndpoints: [searchRes.endpoint, tokenPoolsRes.endpoint],
      fetchedAt:
        searchRes.fetchedAt >= tokenPoolsRes.fetchedAt
          ? searchRes.fetchedAt
          : tokenPoolsRes.fetchedAt,
      cached: searchRes.cached && tokenPoolsRes.cached,
      stale: searchRes.stale || tokenPoolsRes.stale,
    },
  };
}

export async function fetchPoolsForCustomQuery(
  rawQuery: string,
): Promise<PoolsApiResponse> {
  const query = rawQuery.trim();
  if (!isValidSolanaAddress(query)) {
    throw new CoinGeckoClientError(
      "Invalid Solana mint or pool address",
      400,
    );
  }

  const poolPath = `/networks/solana/pools/${query}`;
  try {
    const singlePoolRes = await fetchOnchainJson<RawSinglePoolResponse>(
      poolPath,
      CACHE_TTL_MS.pools,
    );
    const item = singlePoolRes.data?.data;
    if (item) {
      const normalized = normalizePoolItem(item);
      if (normalized) {
        const enriched = await enrichPoolsWithOnChainFees([normalized]);
        return {
          query,
          pairId: null,
          pools: enriched,
          meta: {
            mode: singlePoolRes.mode,
            sourceEndpoints: [singlePoolRes.endpoint],
            fetchedAt: singlePoolRes.fetchedAt,
            cached: singlePoolRes.cached,
            stale: singlePoolRes.stale,
          },
        };
      }
    }
  } catch (err) {
    if (err instanceof CoinGeckoClientError && err.status !== 404) {
      throw err;
    }
  }

  const tokenPoolsPath = `/networks/solana/tokens/${query}/pools?page=1`;
  const tokenPoolsRes = await fetchOnchainJson<RawPoolListResponse>(
    tokenPoolsPath,
    CACHE_TTL_MS.pools,
  );

  const normalized = (tokenPoolsRes.data?.data ?? [])
    .map((item) => normalizePoolItem(item))
    .filter((pool): pool is NormalizedPool => pool !== null);

  const selected = selectArenaPools(normalized, {
    minTvlUsd: 0,
    maxPerDex: MAX_POOLS_PER_DEX,
  });
  const pools = await enrichPoolsWithOnChainFees(selected);

  return {
    query,
    pairId: null,
    pools,
    meta: {
      mode: tokenPoolsRes.mode,
      sourceEndpoints: [tokenPoolsRes.endpoint],
      fetchedAt: tokenPoolsRes.fetchedAt,
      cached: tokenPoolsRes.cached,
      stale: tokenPoolsRes.stale,
    },
  };
}

export async function fetchPoolOhlcv(
  poolAddress: string,
  days: 7 | 14 | 30,
  token: "base" | "quote" = "base",
  currency: "usd" | "token" = "usd",
): Promise<OhlcvApiResponse> {
  const pool = poolAddress.trim();
  if (!isValidSolanaAddress(pool)) {
    throw new CoinGeckoClientError("Invalid Solana pool address", 400);
  }

  const limit = days === 7 ? 168 : days === 14 ? 336 : 720;
  const tokenParam = token === "quote" ? "&token=quote" : "";
  const currencyParam = currency === "token" ? "&currency=token" : "";
  const path = `/networks/solana/pools/${pool}/ohlcv/hour?aggregate=1&limit=${limit}${tokenParam}${currencyParam}`;

  const res = await fetchOnchainJson<RawOhlcvResponse>(path, CACHE_TTL_MS.ohlcv);
  const candles = normalizeOhlcvList(res.data?.data?.attributes?.ohlcv_list);

  return {
    poolAddress: pool,
    days,
    candles,
    meta: {
      mode: res.mode,
      sourceEndpoints: [res.endpoint],
      fetchedAt: res.fetchedAt,
      cached: res.cached,
      stale: res.stale,
    },
  };
}

export async function fetchTokenRisk(
  mintAddress: string,
  poolCreatedAt?: string | null,
): Promise<TokenRiskApiResponse> {
  const mint = mintAddress.trim();
  if (!isValidSolanaAddress(mint)) {
    throw new CoinGeckoClientError("Invalid Solana token mint address", 400);
  }

  const infoPath = `/networks/solana/tokens/${mint}/info`;
  const infoRes = await fetchOnchainJson<RawTokenInfoResponse>(
    infoPath,
    CACHE_TTL_MS.tokenRisk,
  );

  const attrs = infoRes.data?.data?.attributes;
  const sourceEndpoints = [infoRes.endpoint];
  let cached = infoRes.cached;
  let stale = infoRes.stale;

  let top10HolderPct: number | null = null;
  let topHoldersAvailable = false;

  const embeddedTop10 = Number(attrs?.holders?.top_10_percentage);
  if (Number.isFinite(embeddedTop10) && embeddedTop10 > 0) {
    top10HolderPct = embeddedTop10;
    topHoldersAvailable = true;
  } else if (infoRes.mode === "pro") {
    const holdersPath = `/networks/solana/tokens/${mint}/top_holders`;
    try {
      const holdersRes = await fetchOnchainJson<RawTopHoldersResponse>(
        holdersPath,
        CACHE_TTL_MS.tokenRisk,
        { allowDemoFallbackToPublic: false },
      );
      const holders = holdersRes.data?.data?.attributes?.holders ?? [];
      if (holders.length > 0) {
        const sum = holders.slice(0, 10).reduce((acc, item) => {
          const pct = Number(item.percentage);
          return Number.isFinite(pct) ? acc + pct : acc;
        }, 0);
        top10HolderPct = Number(sum.toFixed(2));
        topHoldersAvailable = true;
        sourceEndpoints.push(holdersRes.endpoint);
        cached = cached && holdersRes.cached;
        stale = stale || holdersRes.stale;
      }
    } catch {
      topHoldersAvailable = false;
      top10HolderPct = null;
    }
  }

  const gtScoreRaw = Number(attrs?.gt_score);
  const gtScore = Number.isFinite(gtScoreRaw) ? gtScoreRaw : null;

  const risk = buildTokenRiskSummary({
    mint,
    name: attrs?.name ?? null,
    symbol: attrs?.symbol ?? null,
    gtScore,
    mintAuthority: normalizeAuthority(attrs?.mint_authority),
    freezeAuthority: normalizeAuthority(attrs?.freeze_authority),
    top10HolderPct,
    topHoldersAvailable,
    poolCreatedAt,
  });

  return {
    risk,
    meta: {
      mode: infoRes.mode,
      sourceEndpoints,
      fetchedAt: infoRes.fetchedAt,
      cached,
      stale,
    },
  };
}
