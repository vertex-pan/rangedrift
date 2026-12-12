import {
  CURATED_MIN_TVL_USD,
  DEX_DISPLAY_NAME,
  DEX_ID_MAP,
  PROTOCOL_DEFAULT_FEE_BPS,
} from "@/lib/constants";
import type {
  AuthorityStatus,
  FeeTierSource,
  NormalizedPool,
  OhlcvCandle,
  RawPoolAttributes,
  RawPoolItem,
  RiskLevel,
  TokenRiskSummary,
} from "@/lib/coingecko/types";

const BASE58_SOLANA_REGEX = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function isValidSolanaAddress(value: string): boolean {
  return BASE58_SOLANA_REGEX.test(value.trim());
}

export function stripNetworkPrefix(id: string | undefined): string {
  if (!id) return "";
  const idx = id.indexOf("_");
  return idx >= 0 ? id.slice(idx + 1) : id;
}

function toFiniteNumber(val: unknown): number | null {
  if (typeof val === "number") {
    return Number.isFinite(val) ? val : null;
  }
  if (typeof val === "string" && val.trim().length > 0) {
    const parsed = Number(val);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function parsePairSymbols(poolName: string): {
  baseSymbol: string;
  quoteSymbol: string;
} {
  const cleaned = poolName.replace(/\s+\d+(\.\d+)?%$/, "").trim();
  const parts = cleaned.split(/\s*\/\s*/);
  if (parts.length >= 2) {
    return {
      baseSymbol: parts[0].trim() || "TOKEN",
      quoteSymbol: parts[1].trim() || "QUOTE",
    };
  }
  return { baseSymbol: cleaned || "TOKEN", quoteSymbol: "QUOTE" };
}

export function parseFeeTierBps(
  poolName: string,
  attributes?: RawPoolAttributes,
): { apiFeeTierBps: number | null; feeTierSource: FeeTierSource } {
  const rawCandidates = [
    attributes?.fee_tier,
    attributes?.fee_percentage,
    attributes?.pool_fee_percentage,
  ];

  for (const candidate of rawCandidates) {
    const num = toFiniteNumber(candidate);
    if (num !== null && num > 0) {
      // GeckoTerminal percentage fields are expressed as percentages (e.g. 0.01 = 1 bps, 0.04 = 4 bps, 0.25 = 25 bps, 1.0 = 100 bps)
      // while decimal ratios are < 0.01 (e.g. 0.0005 = 5 bps, 0.0025 = 25 bps, 0.003 = 30 bps).
      const bps = num < 0.01 ? Math.round(num * 10_000) : Math.round(num * 100);
      if (bps > 0 && bps <= 1000) {
        return { apiFeeTierBps: bps, feeTierSource: "api" };
      }
    }
  }

  const nameMatch = poolName.match(/(\d+(?:\.\d+)?)\s*%/);
  if (nameMatch) {
    const pct = Number(nameMatch[1]);
    if (Number.isFinite(pct) && pct > 0 && pct <= 10) {
      return {
        apiFeeTierBps: Math.round(pct * 100),
        feeTierSource: "api",
      };
    }
  }

  return { apiFeeTierBps: null, feeTierSource: "protocol_default" };
}

export function normalizePoolItem(
  item: RawPoolItem,
  expectedBaseMint?: string,
  expectedQuoteMint?: string,
): NormalizedPool | null {
  const dexRawId = item.relationships?.dex?.data?.id ?? "";
  const dexId = DEX_ID_MAP[dexRawId];
  if (!dexId) return null;

  const attrs = item.attributes;
  const address = attrs?.address?.trim() || stripNetworkPrefix(item.id);
  if (!address || !isValidSolanaAddress(address)) return null;

  const baseMint = stripNetworkPrefix(item.relationships?.base_token?.data?.id);
  const quoteMint = stripNetworkPrefix(item.relationships?.quote_token?.data?.id);
  if (!baseMint || !quoteMint) return null;

  let isInverted = false;
  if (expectedBaseMint && expectedQuoteMint) {
    const directMatch =
      baseMint === expectedBaseMint && quoteMint === expectedQuoteMint;
    const inverseMatch =
      baseMint === expectedQuoteMint && quoteMint === expectedBaseMint;

    if (!directMatch && !inverseMatch) {
      return null;
    }
    isInverted = inverseMatch;
  }

  const name = attrs?.name?.trim() || `${baseMint.slice(0, 4)}/${quoteMint.slice(0, 4)}`;
  const parsedSymbols = parsePairSymbols(name);
  const baseSymbol = isInverted ? parsedSymbols.quoteSymbol : parsedSymbols.baseSymbol;
  const quoteSymbol = isInverted ? parsedSymbols.baseSymbol : parsedSymbols.quoteSymbol;

  const rawPriceUsd = toFiniteNumber(
    isInverted ? attrs?.quote_token_price_usd : attrs?.base_token_price_usd,
  );
  const rawPriceInQuote = toFiniteNumber(attrs?.base_token_price_quote_token);
  const priceInQuote =
    rawPriceInQuote !== null && rawPriceInQuote > 0
      ? isInverted
        ? 1 / rawPriceInQuote
        : rawPriceInQuote
      : null;

  const tvlUsd = Math.max(0, toFiniteNumber(attrs?.reserve_in_usd) ?? 0);
  const volume24hUsd = Math.max(0, toFiniteNumber(attrs?.volume_usd?.h24) ?? 0);

  const { apiFeeTierBps, feeTierSource } = parseFeeTierBps(name, attrs);
  const effectiveFeeTierBps = apiFeeTierBps ?? PROTOCOL_DEFAULT_FEE_BPS[dexId];

  const estDailyFeeToTvlPct =
    tvlUsd > 0
      ? ((volume24hUsd * (effectiveFeeTierBps / 10_000)) / tvlUsd) * 100
      : null;

  const buys = toFiniteNumber(attrs?.transactions?.h24?.buys);
  const sells = toFiniteNumber(attrs?.transactions?.h24?.sells);

  return {
    address,
    name,
    dexId,
    dexRawId,
    dexName: DEX_DISPLAY_NAME[dexId],
    baseMint: isInverted ? quoteMint : baseMint,
    quoteMint: isInverted ? baseMint : quoteMint,
    baseSymbol,
    quoteSymbol,
    priceUsd: rawPriceUsd,
    priceInQuote,
    tvlUsd,
    volume24hUsd,
    estDailyFeeToTvlPct,
    apiFeeTierBps,
    effectiveFeeTierBps,
    feeTierSource,
    poolCreatedAt: attrs?.pool_created_at ?? null,
    txns24h:
      buys !== null && sells !== null
        ? { buys: Math.max(0, Math.round(buys)), sells: Math.max(0, Math.round(sells)) }
        : null,
    lowLiquidity: tvlUsd < CURATED_MIN_TVL_USD,
    isInverted: isInverted || undefined,
  };
}

export function selectArenaPools(
  pools: NormalizedPool[],
  options: { minTvlUsd: number; maxPerDex: number },
): NormalizedPool[] {
  const deduped = new Map<string, NormalizedPool>();
  for (const pool of pools) {
    if (pool.tvlUsd < options.minTvlUsd) continue;
    const existing = deduped.get(pool.address);
    if (
      !existing ||
      pool.volume24hUsd > existing.volume24hUsd ||
      (pool.volume24hUsd === existing.volume24hUsd && pool.tvlUsd > existing.tvlUsd)
    ) {
      deduped.set(pool.address, pool);
    }
  }

  const sorted = Array.from(deduped.values()).sort((a, b) => {
    if (b.volume24hUsd !== a.volume24hUsd) {
      return b.volume24hUsd - a.volume24hUsd;
    }
    return b.tvlUsd - a.tvlUsd;
  });

  const countsByDex: Record<string, number> = {};
  const selected: NormalizedPool[] = [];

  for (const pool of sorted) {
    const count = countsByDex[pool.dexId] ?? 0;
    if (count >= options.maxPerDex) continue;
    countsByDex[pool.dexId] = count + 1;
    selected.push(pool);
  }

  return selected;
}

export function normalizeOhlcvList(list: unknown): OhlcvCandle[] {
  if (!Array.isArray(list)) return [];

  const byTs = new Map<number, OhlcvCandle>();
  for (const row of list) {
    if (!Array.isArray(row) || row.length < 6) continue;
    const ts = toFiniteNumber(row[0]);
    const open = toFiniteNumber(row[1]);
    const high = toFiniteNumber(row[2]);
    const low = toFiniteNumber(row[3]);
    const close = toFiniteNumber(row[4]);
    const volume = toFiniteNumber(row[5]) ?? 0;

    if (
      ts === null ||
      open === null ||
      high === null ||
      low === null ||
      close === null ||
      open <= 0 ||
      high <= 0 ||
      low <= 0 ||
      close <= 0
    ) {
      continue;
    }

    byTs.set(Math.trunc(ts), {
      ts: Math.trunc(ts),
      open,
      high,
      low,
      close,
      volume: Math.max(0, volume),
    });
  }

  return Array.from(byTs.values()).sort((a, b) => a.ts - b.ts);
}

export function normalizeAuthority(val: unknown): AuthorityStatus {
  if (val === false) return "disabled";
  if (val === true) return "enabled";
  if (typeof val === "string") {
    const normalized = val.trim().toLowerCase();
    if (normalized === "no" || normalized === "false" || normalized === "disabled") {
      return "disabled";
    }
    if (normalized === "yes" || normalized === "true" || normalized === "enabled") {
      return "enabled";
    }
  }
  return "unknown";
}

export function buildTokenRiskSummary(input: {
  mint: string;
  name: string | null;
  symbol: string | null;
  gtScore: number | null;
  mintAuthority: AuthorityStatus;
  freezeAuthority: AuthorityStatus;
  top10HolderPct: number | null;
  topHoldersAvailable: boolean;
  poolCreatedAt?: string | null;
  nowMs?: number;
}): TokenRiskSummary {
  const flags: string[] = [];

  if (input.mintAuthority === "enabled") {
    flags.push("Mint authority active");
  }
  if (input.freezeAuthority === "enabled") {
    flags.push("Freeze authority active");
  }
  if (input.topHoldersAvailable && input.top10HolderPct !== null && input.top10HolderPct > 40) {
    flags.push(`Top-10 holders control ${input.top10HolderPct.toFixed(1)}%`);
  }

  let poolAgeDays: number | null = null;
  if (input.poolCreatedAt) {
    const createdMs = Date.parse(input.poolCreatedAt);
    if (Number.isFinite(createdMs)) {
      const diffDays = ((input.nowMs ?? Date.now()) - createdMs) / (1000 * 60 * 60 * 24);
      if (diffDays >= 0) {
        poolAgeDays = Math.floor(diffDays);
        if (poolAgeDays < 7) {
          flags.push(`Young pool (${poolAgeDays}d old)`);
        }
      }
    }
  }

  if (input.gtScore !== null && input.gtScore < 50) {
    flags.push(`Low GT score (${input.gtScore.toFixed(1)})`);
  }

  let riskLevel: RiskLevel = "low";
  if (
    input.mintAuthority === "enabled" ||
    input.freezeAuthority === "enabled" ||
    (input.top10HolderPct !== null && input.top10HolderPct > 50)
  ) {
    riskLevel = "elevated";
  } else if (flags.length > 0) {
    riskLevel = "moderate";
  } else if (
    input.gtScore === null &&
    input.mintAuthority === "unknown" &&
    input.freezeAuthority === "unknown"
  ) {
    riskLevel = "unknown";
  } else if (
    input.mintAuthority === "unknown" ||
    input.freezeAuthority === "unknown"
  ) {
    riskLevel = "partial";
  }

  return {
    mint: input.mint,
    name: input.name,
    symbol: input.symbol,
    gtScore: input.gtScore,
    mintAuthority: input.mintAuthority,
    freezeAuthority: input.freezeAuthority,
    top10HolderPct: input.top10HolderPct,
    topHoldersAvailable: input.topHoldersAvailable,
    poolAgeDays,
    flags,
    riskLevel,
  };
}
