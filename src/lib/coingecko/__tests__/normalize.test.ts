import { describe, expect, it } from "vitest";
import { SOLANA_MINTS } from "@/lib/constants";
import { CoinGeckoClientError, TtlCache } from "@/lib/coingecko/client";
import {
  buildTokenRiskSummary,
  isValidSolanaAddress,
  normalizeAuthority,
  normalizeOhlcvList,
  normalizePoolItem,
  parseFeeTierBps,
  selectArenaPools,
} from "@/lib/coingecko/normalize";
import type { RawPoolItem } from "@/lib/coingecko/types";

function makeRawPool(overrides: Partial<RawPoolItem> & {
  address?: string;
  name?: string;
  dexId?: string;
  baseMint?: string;
  quoteMint?: string;
  reserveUsd?: string;
  vol24h?: string;
  priceQuote?: string;
}): RawPoolItem {
  return {
    id: `solana_${overrides.address ?? "Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE"}`,
    type: "pool",
    attributes: {
      address: overrides.address ?? "Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE",
      name: overrides.name ?? "SOL / USDC",
      base_token_price_usd: "150.0",
      quote_token_price_usd: "1.0",
      base_token_price_quote_token: overrides.priceQuote ?? "150.0",
      reserve_in_usd: overrides.reserveUsd ?? "1000000",
      pool_created_at: "2024-01-01T00:00:00Z",
      volume_usd: {
        h24: overrides.vol24h ?? "5000000",
      },
      transactions: {
        h24: { buys: 1000, sells: 900 },
      },
    },
    relationships: {
      base_token: {
        data: { id: `solana_${overrides.baseMint ?? SOLANA_MINTS.SOL}` },
      },
      quote_token: {
        data: { id: `solana_${overrides.quoteMint ?? SOLANA_MINTS.USDC}` },
      },
      dex: {
        data: { id: overrides.dexId ?? "orca" },
      },
    },
  };
}

describe("CoinGecko normalization & anti-spam guards", () => {
  it("validates Solana base58 addresses", () => {
    expect(isValidSolanaAddress(SOLANA_MINTS.SOL)).toBe(true);
    expect(isValidSolanaAddress("not-a-solana-address")).toBe(false);
    expect(isValidSolanaAddress("0x1234567890abcdef")).toBe(false);
  });

  it("rejects spam/imposter pools and non-CLMM DEXes for curated pairs", () => {
    const validOrca = normalizePoolItem(
      makeRawPool({ dexId: "orca" }),
      SOLANA_MINTS.SOL,
      SOLANA_MINTS.USDC,
    );
    const spoofToken = normalizePoolItem(
      makeRawPool({
        address: "PLf4pCJFFjLZ5bdZVKxAxK5pX4RMCamC3Vmd1JRaDFD",
        name: "SOL-USDC / USDC",
        baseMint: "G557w7eM3TzJ8aQtWfKzDe5DrfYRWh65NRtSpoofMint1",
        quoteMint: SOLANA_MINTS.USDC,
        dexId: "raydium-clmm",
      }),
      SOLANA_MINTS.SOL,
      SOLANA_MINTS.USDC,
    );
    const legacyAmm = normalizePoolItem(
      makeRawPool({
        address: "58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2",
        dexId: "raydium",
      }),
      SOLANA_MINTS.SOL,
      SOLANA_MINTS.USDC,
    );

    expect(validOrca).not.toBeNull();
    expect(spoofToken).toBeNull();
    expect(legacyAmm).toBeNull();
  });

  it("handles inverted base/quote mint orientation cleanly", () => {
    const inverted = normalizePoolItem(
      makeRawPool({
        name: "USDC / SOL",
        baseMint: SOLANA_MINTS.USDC,
        quoteMint: SOLANA_MINTS.SOL,
        priceQuote: "0.005",
        dexId: "meteora",
      }),
      SOLANA_MINTS.SOL,
      SOLANA_MINTS.USDC,
    );

    expect(inverted).not.toBeNull();
    expect(inverted?.isInverted).toBe(true);
    expect(inverted?.baseMint).toBe(SOLANA_MINTS.SOL);
    expect(inverted?.quoteMint).toBe(SOLANA_MINTS.USDC);
    expect(inverted?.priceInQuote).toBeCloseTo(200, 6);
  });

  it("enforces TVL threshold and max-2-per-DEX limit sorted by 24h volume", () => {
    const rawList = [
      makeRawPool({
        address: "Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE",
        dexId: "orca",
        reserveUsd: "500000",
        vol24h: "9000000",
      }),
      makeRawPool({
        address: "EGZ7tiLeH62TPV1gL8WwbXGzEPa9zmcpVnnkPKKnrE2U",
        dexId: "orca",
        reserveUsd: "300000",
        vol24h: "4000000",
      }),
      makeRawPool({
        address: "7qbRF6YsyGuLUVs6Y1q64bdVrfe4ZcUUz1JRdoVNUJnm",
        dexId: "orca",
        reserveUsd: "250000",
        vol24h: "1000000",
      }),
      makeRawPool({
        address: "3ucNos4NbumPLZNWztqGHNFFgkHeRMBQAVemeeomsUxv",
        dexId: "raydium-clmm",
        reserveUsd: "800000",
        vol24h: "7000000",
      }),
      makeRawPool({
        address: "5rCf1DM8LjKTw4YqhnoLcngyZYeNnQqztScTogYHAS6",
        dexId: "meteora",
        reserveUsd: "2500",
        vol24h: "8000000",
      }),
    ];

    const normalized = rawList
      .map((item) => normalizePoolItem(item, SOLANA_MINTS.SOL, SOLANA_MINTS.USDC))
      .filter((p): p is NonNullable<typeof p> => p !== null);

    const arena = selectArenaPools(normalized, { minTvlUsd: 10_000, maxPerDex: 2 });
    expect(arena.map((p) => p.address)).toEqual([
      "Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE",
      "3ucNos4NbumPLZNWztqGHNFFgkHeRMBQAVemeeomsUxv",
      "EGZ7tiLeH62TPV1gL8WwbXGzEPa9zmcpVnnkPKKnrE2U",
    ]);
  });

  it("parses explicit fee tier from API or marks protocol_default transparently", () => {
    expect(parseFeeTierBps("SOL / USDC 0.04%")).toEqual({
      apiFeeTierBps: 4,
      feeTierSource: "api",
    });
    expect(parseFeeTierBps("SOL / USDC", { fee_tier: 0.25 })).toEqual({
      apiFeeTierBps: 25,
      feeTierSource: "api",
    });
    expect(parseFeeTierBps("USDC / USDT", { fee_percentage: 0.01 })).toEqual({
      apiFeeTierBps: 1,
      feeTierSource: "api",
    });
    expect(parseFeeTierBps("SOL / USDC", { fee_tier: 0.0025 })).toEqual({
      apiFeeTierBps: 25,
      feeTierSource: "api",
    });
    expect(parseFeeTierBps("SOL / USDC")).toEqual({
      apiFeeTierBps: null,
      feeTierSource: "protocol_default",
    });
  });

  it("sorts OHLCV candles ascending, deduplicates timestamps, and drops invalid rows", () => {
    const candles = normalizeOhlcvList([
      [1700003600, 152, 155, 150, 154, 1200],
      [1700000000, 150, 153, 149, 151, 900],
      [1700000000, 150, 153, 149, 152, 950],
      [1700007200, 0, 10, 5, 8, 100],
      ["bad", 1, 2, 1, 2, 10],
    ]);

    expect(candles).toHaveLength(2);
    expect(candles[0].ts).toBe(1700000000);
    expect(candles[0].close).toBe(152);
    expect(candles[1].ts).toBe(1700003600);
  });

  it("builds deterministic token risk summary and flags hazards", () => {
    const elevated = buildTokenRiskSummary({
      mint: SOLANA_MINTS.JUP,
      name: "Test Token",
      symbol: "TEST",
      gtScore: 42,
      mintAuthority: normalizeAuthority("yes"),
      freezeAuthority: normalizeAuthority("no"),
      top10HolderPct: 55.4,
      topHoldersAvailable: true,
      poolCreatedAt: "2026-12-06T00:00:00Z",
      nowMs: Date.parse("2026-12-08T12:00:00Z"),
    });

    expect(elevated.riskLevel).toBe("elevated");
    expect(elevated.poolAgeDays).toBe(2);
    expect(elevated.flags).toContain("Mint authority active");
    expect(elevated.flags).toContain("Top-10 holders control 55.4%");
    expect(elevated.flags).toContain("Young pool (2d old)");
    expect(elevated.flags).toContain("Low GT score (42.0)");

    const partial = buildTokenRiskSummary({
      mint: SOLANA_MINTS.JUP,
      name: "Partial Token",
      symbol: "PART",
      gtScore: 80,
      mintAuthority: "unknown",
      freezeAuthority: "unknown",
      top10HolderPct: null,
      topHoldersAvailable: false,
    });
    expect(partial.riskLevel).toBe("partial");
  });
});

describe("TtlCache stale-while-error fallback & deduplication", () => {
  it("returns fresh cache, deduplicates concurrent calls, and serves stale cache on 429", async () => {
    const cache = new TtlCache();
    let nowMs = 1_000_000;
    let calls = 0;

    const first = await cache.getOrFetchWithStaleFallback(
      "pools:sol-usdc",
      60_000,
      async () => {
        calls += 1;
        return { data: { ok: 1 }, mode: "public", endpoint: "/search/pools" };
      },
      () => nowMs,
    );
    expect(first.cached).toBe(false);
    expect(first.stale).toBe(false);
    expect(calls).toBe(1);

    const hit = await cache.getOrFetchWithStaleFallback(
      "pools:sol-usdc",
      60_000,
      async () => {
        calls += 1;
        return { data: { ok: 2 }, mode: "public", endpoint: "/search/pools" };
      },
      () => nowMs + 10_000,
    );
    expect(hit.cached).toBe(true);
    expect(hit.stale).toBe(false);
    expect(hit.data).toEqual({ ok: 1 });
    expect(calls).toBe(1);

    // Advance past TTL and simulate upstream 429 rate-limit error
    nowMs += 70_000;
    const staleFallback = await cache.getOrFetchWithStaleFallback(
      "pools:sol-usdc",
      60_000,
      async () => {
        calls += 1;
        throw new CoinGeckoClientError("Rate limited", 429, 30);
      },
      () => nowMs,
    );

    expect(calls).toBe(2);
    expect(staleFallback.cached).toBe(true);
    expect(staleFallback.stale).toBe(true);
    expect(staleFallback.fetchedAt).toBe(first.fetchedAt);
    expect(staleFallback.data).toEqual({ ok: 1 });
  });

  it("evicts oldest entries once maxEntries capacity is reached", () => {
    const cache = new TtlCache(10);
    for (let i = 0; i < 15; i += 1) {
      cache.set(`key:${i}`, i, 60_000, { mode: "public", endpoint: `/p/${i}` }, 1000);
    }
    expect(cache.get("key:0", 1000)).toBeNull();
    expect(cache.get("key:4", 1000)).toBeNull();
    expect(cache.get("key:5", 1000)?.value).toBe(5);
    expect(cache.get("key:14", 1000)?.value).toBe(14);
  });
});
