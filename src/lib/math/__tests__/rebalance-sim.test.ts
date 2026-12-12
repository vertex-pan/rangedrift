import { describe, expect, it } from "vitest";
import type { OhlcvCandle } from "@/lib/coingecko/types";
import { computeVolatilityPresets } from "@/lib/math/presets";
import { runRebalanceSimulation } from "@/lib/math/rebalance-sim";

function makeCandles(closes: number[], volumePerCandle = 50_000): OhlcvCandle[] {
  return closes.map((close, idx) => ({
    ts: 1_700_000_000 + idx * 3600,
    open: idx === 0 ? close : closes[idx - 1],
    high: close * 1.01,
    low: close * 0.99,
    close,
    volume: volumePerCandle,
  }));
}

describe("Rebalance Trap simulation engine", () => {
  it("satisfies exact mathematical identity: LazyHold - HODL === Fees + IL", () => {
    const candles = makeCandles(
      [100, 102, 105, 108, 111, 109, 104, 98, 95, 97, 101, 104],
      250_000,
    );

    const res = runRebalanceSimulation({
      candles,
      capitalUsd: 1000,
      pMin: 96,
      pMax: 106,
      poolTvlUsd: 500_000,
      feeTierBps: 25,
      rebalanceTriggerHours: 2,
      slippageBps: 25,
      solanaGasCostUsd: 0.02,
    });

    const { lazyHold, hodl, activeRebalance } = res.strategies;

    expect(lazyHold.finalValueUsd - hodl.finalValueUsd).toBeCloseTo(
      lazyHold.feesEarnedUsd + lazyHold.impermanentLossUsd,
      6,
    );

    expect(activeRebalance.finalValueUsd - hodl.finalValueUsd).toBeCloseTo(
      activeRebalance.feesEarnedUsd +
        activeRebalance.impermanentLossUsd -
        activeRebalance.rebalanceCostUsd,
      6,
    );
  });

  it("exposes The Rebalance Trap on choppy/whipsaw price action", () => {
    // Price repeatedly exits and whipsaws back, locking in IL + swap/slippage costs
    const whipsawCloses = [
      100, 93, 92, // exits below for 2h -> rebalances down around 92
      102, 103,    // whipsaws up -> exits new range for 2h -> rebalances up around 103
      92, 91,      // drops back -> exits for 2h -> rebalances down around 91
      100, 101,    // returns to 100 while Lazy Hold recovers IL
      100,
    ];
    const candles = makeCandles(whipsawCloses, 20_000);

    const res = runRebalanceSimulation({
      candles,
      capitalUsd: 1000,
      pMin: 95,
      pMax: 105,
      poolTvlUsd: 2_000_000,
      feeTierBps: 25,
      rebalanceTriggerHours: 2,
      slippageBps: 30,
      solanaGasCostUsd: 0.05,
    });

    expect(res.rebalanceEvents.length).toBeGreaterThanOrEqual(2);
    expect(res.strategies.activeRebalance.rebalanceCostUsd).toBeGreaterThan(0);
    expect(res.strategies.activeRebalance.finalValueUsd).toBeLessThan(
      res.strategies.lazyHold.finalValueUsd,
    );
    expect(res.rebalanceTrapDetected).toBe(true);
    expect(res.rebalanceTrapDeltaUsd).toBeLessThan(0);
  });

  it("debounces rebalance triggers using consecutive out-of-range hours", () => {
    // Only 1 candle outside range [95, 105], then immediately returns inside
    const candles = makeCandles([100, 92, 99, 101, 100], 100_000);

    const res = runRebalanceSimulation({
      candles,
      capitalUsd: 1000,
      pMin: 95,
      pMax: 105,
      poolTvlUsd: 500_000,
      feeTierBps: 25,
      rebalanceTriggerHours: 2,
    });

    expect(res.rebalanceEvents).toHaveLength(0);
    expect(res.strategies.activeRebalance.rebalanceCount).toBe(0);
    expect(res.strategies.activeRebalance.finalValueUsd).toBeCloseTo(
      res.strategies.lazyHold.finalValueUsd,
      8,
    );
  });

  it("computes breakevenDays and preserves exact identity even near capital exhaustion", () => {
    const candles = makeCandles([100, 80, 75, 120, 125, 70, 65, 130, 135], 10_000);
    const res = runRebalanceSimulation({
      candles,
      capitalUsd: 0.5,
      pMin: 95,
      pMax: 105,
      poolTvlUsd: 500_000,
      feeTierBps: 25,
      rebalanceTriggerHours: 1,
      slippageBps: 100,
      solanaGasCostUsd: 0.2,
    });

    const { activeRebalance, lazyHold, hodl } = res.strategies;
    expect(activeRebalance.finalValueUsd - hodl.finalValueUsd).toBeCloseTo(
      activeRebalance.feesEarnedUsd +
        activeRebalance.impermanentLossUsd -
        activeRebalance.rebalanceCostUsd,
      6,
    );
    expect(lazyHold.breakevenDays).not.toBeNull();
    expect(res.mathAudit.concentrationMultiplier).toBeGreaterThan(1);
  });

  it("handles non-stablecoin quote pairs (e.g. JUP/SOL) in quote units and preserves USD accounting identity", () => {
    const candles = makeCandles(
      [0.005, 0.0052, 0.0056, 0.0061, 0.0055, 0.0048, 0.0044, 0.0051],
      100_000,
    );
    const res = runRebalanceSimulation({
      candles,
      capitalUsd: 1500,
      pMin: 0.0046,
      pMax: 0.0055,
      poolTvlUsd: 500_000,
      feeTierBps: 25,
      rebalanceTriggerHours: 1,
      quotePriceUsd: 150,
    });

    const { lazyHold, hodl, activeRebalance } = res.strategies;
    expect(res.mathAudit.quotePriceUsd).toBe(150);
    expect(res.rebalanceEvents.length).toBeGreaterThanOrEqual(1);
    expect(lazyHold.finalValueUsd - hodl.finalValueUsd).toBeCloseTo(
      lazyHold.feesEarnedUsd + lazyHold.impermanentLossUsd,
      6,
    );
    expect(activeRebalance.finalValueUsd - hodl.finalValueUsd).toBeCloseTo(
      activeRebalance.feesEarnedUsd +
        activeRebalance.impermanentLossUsd -
        activeRebalance.rebalanceCostUsd,
      6,
    );
  });
});

describe("Volatility-driven range presets", () => {
  it("produces strictly ordered log-symmetric presets clamped between 3% and 60%", () => {
    const flatCandles = makeCandles(Array(30).fill(100));
    const flat = computeVolatilityPresets(flatCandles, 100);

    expect(flat.presets.tight.halfWidthPct).toBeGreaterThanOrEqual(3);
    expect(flat.presets.tight.halfWidthPct).toBeLessThan(
      flat.presets.balanced.halfWidthPct,
    );
    expect(flat.presets.balanced.halfWidthPct).toBeLessThan(
      flat.presets.wide.halfWidthPct,
    );
    expect(flat.presets.wide.halfWidthPct).toBeLessThanOrEqual(60);
    expect(
      flat.presets.balanced.pMin * flat.presets.balanced.pMax,
    ).toBeCloseTo(100 * 100, 6);

    const wildPrices = Array.from({ length: 48 }, (_, i) =>
      i % 2 === 0 ? 100 : 165,
    );
    const wild = computeVolatilityPresets(makeCandles(wildPrices), 120);
    expect(wild.presets.wide.halfWidthPct).toBeLessThanOrEqual(60);
    expect(wild.presets.tight.halfWidthPct).toBeLessThan(
      wild.presets.balanced.halfWidthPct,
    );
    expect(wild.presets.balanced.halfWidthPct).toBeLessThan(
      wild.presets.wide.halfWidthPct,
    );
  });
});
