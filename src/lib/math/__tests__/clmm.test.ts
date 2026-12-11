import { describe, expect, it } from "vitest";
import {
  computeCandleFeeUsd,
  computeCandleInRangeFraction,
  computeConcentrationMultiplier,
  computeImpermanentLoss,
  computeInitialPosition,
  computePositionAtPrice,
} from "@/lib/math/clmm";

describe("CLMM concentrated liquidity mathematics", () => {
  it("computes exact deposit split and preserves capital at entry price", () => {
    const capital = 1000;
    const p0 = 100;
    const pMin = 81; // sqrt = 9
    const pMax = 121; // sqrt = 11

    const pos = computeInitialPosition(capital, p0, pMin, pMax);

    // Hand calculation:
    // xUnit = 1/10 - 1/11 = 1/110
    // yUnit = 10 - 9 = 1
    // unitValueUsd = (1/110)*100 + 1 = 210/110 = 21/11
    // L = 1000 / (21/11) = 11000/21
    expect(pos.liquidity).toBeCloseTo(11000 / 21, 8);
    expect(pos.baseAmount * p0 + pos.quoteUsd).toBeCloseTo(capital, 8);
    expect(pos.baseSharePct + pos.quoteSharePct).toBeCloseTo(100, 8);
  });

  it("shifts 100% into base token below pMin and 100% into quote above pMax", () => {
    const pos = computeInitialPosition(1000, 100, 80, 125);

    const below = computePositionAtPrice(pos.liquidity, 70, 80, 125);
    expect(below.inRange).toBe(false);
    expect(below.side).toBe("below");
    expect(below.quoteUsd).toBe(0);
    expect(below.baseAmount).toBeGreaterThan(0);
    expect(below.valueUsd).toBeCloseTo(below.baseAmount * 70, 8);

    const above = computePositionAtPrice(pos.liquidity, 140, 80, 125);
    expect(above.inRange).toBe(false);
    expect(above.side).toBe("above");
    expect(above.baseAmount).toBe(0);
    expect(above.quoteUsd).toBeCloseTo(above.valueUsd, 8);
  });

  it("produces zero IL at entry price and strictly negative IL when price diverges", () => {
    const pos = computeInitialPosition(1000, 100, 80, 125);

    const atEntry = computeImpermanentLoss(
      pos.liquidity,
      pos.baseAmount,
      pos.quoteUsd,
      100,
      80,
      125,
    );
    expect(atEntry.ilUsd).toBeCloseTo(0, 8);

    const up = computeImpermanentLoss(
      pos.liquidity,
      pos.baseAmount,
      pos.quoteUsd,
      120,
      80,
      125,
    );
    const down = computeImpermanentLoss(
      pos.liquidity,
      pos.baseAmount,
      pos.quoteUsd,
      82,
      80,
      125,
    );
    expect(up.ilUsd).toBeLessThan(0);
    expect(down.ilUsd).toBeLessThan(0);
  });

  it("computes exact candle overlap fraction inside [pMin, pMax]", () => {
    expect(computeCandleInRangeFraction(90, 110, 80, 120)).toBe(1);
    expect(computeCandleInRangeFraction(70, 79, 80, 120)).toBe(0);
    expect(computeCandleInRangeFraction(70, 90, 80, 120)).toBeCloseTo(0.5, 8);
    expect(computeCandleInRangeFraction(100, 140, 80, 120)).toBeCloseTo(0.5, 8);
    expect(computeCandleInRangeFraction(100, 100, 80, 120)).toBe(1);
    expect(computeCandleInRangeFraction(130, 130, 80, 120)).toBe(0);
  });

  it("computes conservative fee share without unrealistic multipliers", () => {
    // volume = 100,000, fee = 25 bps (0.25% => 250 total pool fees)
    // position = 1,000, poolTvl = 99,000, activeLiquidityRatio = 1.0 => share = 1000/100000 = 1%
    // expected fee = 250 * 0.01 * 0.5 overlap = 1.25
    const fee = computeCandleFeeUsd({
      candleVolumeUsd: 100_000,
      feeTierBps: 25,
      positionValueUsd: 1_000,
      poolTvlUsd: 99_000,
      activeLiquidityRatio: 1.0,
      inRangeFraction: 0.5,
    });

    expect(fee).toBeCloseTo(1.25, 8);
  });

  it("rewards tighter CLMM ranges with a higher concentration multiplier and fee share", () => {
    const tightConc = computeConcentrationMultiplier(95, 105);
    const wideConc = computeConcentrationMultiplier(50, 200);
    expect(tightConc).toBeGreaterThan(wideConc);
    expect(tightConc).toBeLessThanOrEqual(12);

    const tightFee = computeCandleFeeUsd({
      candleVolumeUsd: 100_000,
      feeTierBps: 25,
      positionValueUsd: 1_000,
      poolTvlUsd: 100_000,
      activeLiquidityRatio: 1.0,
      inRangeFraction: 1,
      concentrationMultiplier: tightConc,
    });
    const wideFee = computeCandleFeeUsd({
      candleVolumeUsd: 100_000,
      feeTierBps: 25,
      positionValueUsd: 1_000,
      poolTvlUsd: 100_000,
      activeLiquidityRatio: 1.0,
      inRangeFraction: 1,
      concentrationMultiplier: wideConc,
    });

    expect(tightFee).toBeGreaterThan(wideFee);
  });
});
