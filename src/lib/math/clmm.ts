export interface InitialClmmPosition {
  liquidity: number;
  baseAmount: number;
  quoteUsd: number;
  baseSharePct: number;
  quoteSharePct: number;
  pMin: number;
  pMax: number;
  entryPrice: number;
}

export interface PositionSnapshot {
  baseAmount: number;
  quoteUsd: number;
  valueUsd: number;
  inRange: boolean;
  side: "below" | "in_range" | "above";
}

export interface ImpermanentLossResult {
  lpValueUsd: number;
  hodlValueUsd: number;
  ilUsd: number;
  ilPct: number;
}

export interface CandleFeeParams {
  candleVolumeUsd: number;
  feeTierBps: number;
  positionValueUsd: number;
  poolTvlUsd: number;
  activeLiquidityRatio: number;
  inRangeFraction: number;
  concentrationMultiplier?: number;
}

export function computeConcentrationMultiplier(
  pMin: number,
  pMax: number,
  maxMultiplier = 12,
): number {
  if (!Number.isFinite(pMin) || !Number.isFinite(pMax) || pMin <= 0 || pMax <= pMin) {
    return 1;
  }
  const ratioQuarter = Math.pow(pMin / pMax, 0.25);
  const denom = 1 - ratioQuarter;
  if (!Number.isFinite(denom) || denom <= 1e-6) {
    return maxMultiplier;
  }
  const raw = 1 / denom;
  return Math.min(maxMultiplier, Math.max(1, raw));
}

function assertPositiveFinite(value: number, label: string): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${label} must be a finite positive number`);
  }
}

export function computeInitialPosition(
  capitalUsd: number,
  entryPrice: number,
  pMin: number,
  pMax: number,
): InitialClmmPosition {
  assertPositiveFinite(capitalUsd, "capitalUsd");
  assertPositiveFinite(entryPrice, "entryPrice");
  assertPositiveFinite(pMin, "pMin");
  assertPositiveFinite(pMax, "pMax");
  if (pMax <= pMin) {
    throw new RangeError("pMax must be strictly greater than pMin");
  }

  const sqrtPa = Math.sqrt(pMin);
  const sqrtPb = Math.sqrt(pMax);
  const sqrtP = Math.sqrt(entryPrice);

  let liquidity = 0;
  let baseAmount = 0;
  let quoteUsd = 0;

  if (entryPrice <= pMin) {
    baseAmount = capitalUsd / entryPrice;
    quoteUsd = 0;
    const invDelta = 1 / sqrtPa - 1 / sqrtPb;
    liquidity = baseAmount / invDelta;
  } else if (entryPrice >= pMax) {
    baseAmount = 0;
    quoteUsd = capitalUsd;
    liquidity = quoteUsd / (sqrtPb - sqrtPa);
  } else {
    const xUnit = 1 / sqrtP - 1 / sqrtPb;
    const yUnit = sqrtP - sqrtPa;
    const unitValueUsd = xUnit * entryPrice + yUnit;
    liquidity = capitalUsd / unitValueUsd;
    baseAmount = liquidity * xUnit;
    quoteUsd = liquidity * yUnit;
  }

  const baseValueUsd = baseAmount * entryPrice;
  const baseSharePct = (baseValueUsd / capitalUsd) * 100;
  const quoteSharePct = (quoteUsd / capitalUsd) * 100;

  return {
    liquidity,
    baseAmount,
    quoteUsd,
    baseSharePct,
    quoteSharePct,
    pMin,
    pMax,
    entryPrice,
  };
}

export function computePositionAtPrice(
  liquidity: number,
  price: number,
  pMin: number,
  pMax: number,
): PositionSnapshot {
  if (!Number.isFinite(liquidity) || liquidity < 0) {
    throw new RangeError("liquidity must be finite and non-negative");
  }
  assertPositiveFinite(price, "price");
  assertPositiveFinite(pMin, "pMin");
  assertPositiveFinite(pMax, "pMax");
  if (pMax <= pMin) {
    throw new RangeError("pMax must be strictly greater than pMin");
  }

  const sqrtPa = Math.sqrt(pMin);
  const sqrtPb = Math.sqrt(pMax);

  if (price <= pMin) {
    const baseAmount = liquidity * (1 / sqrtPa - 1 / sqrtPb);
    const quoteUsd = 0;
    return {
      baseAmount,
      quoteUsd,
      valueUsd: baseAmount * price,
      inRange: false,
      side: "below",
    };
  }

  if (price >= pMax) {
    const baseAmount = 0;
    const quoteUsd = liquidity * (sqrtPb - sqrtPa);
    return {
      baseAmount,
      quoteUsd,
      valueUsd: quoteUsd,
      inRange: false,
      side: "above",
    };
  }

  const sqrtP = Math.sqrt(price);
  const baseAmount = liquidity * (1 / sqrtP - 1 / sqrtPb);
  const quoteUsd = liquidity * (sqrtP - sqrtPa);
  return {
    baseAmount,
    quoteUsd,
    valueUsd: baseAmount * price + quoteUsd,
    inRange: true,
    side: "in_range",
  };
}

export function computeImpermanentLoss(
  liquidity: number,
  x0: number,
  y0: number,
  price: number,
  pMin: number,
  pMax: number,
): ImpermanentLossResult {
  const snapshot = computePositionAtPrice(liquidity, price, pMin, pMax);
  const hodlValueUsd = x0 * price + y0;
  const ilUsd = snapshot.valueUsd - hodlValueUsd;
  const ilPct = hodlValueUsd > 0 ? (ilUsd / hodlValueUsd) * 100 : 0;

  return {
    lpValueUsd: snapshot.valueUsd,
    hodlValueUsd,
    ilUsd,
    ilPct,
  };
}

export function computeCandleInRangeFraction(
  low: number,
  high: number,
  pMin: number,
  pMax: number,
): number {
  if (
    !Number.isFinite(low) ||
    !Number.isFinite(high) ||
    !Number.isFinite(pMin) ||
    !Number.isFinite(pMax) ||
    pMax <= pMin
  ) {
    return 0;
  }

  const candleLow = Math.min(low, high);
  const candleHigh = Math.max(low, high);

  if (candleHigh <= candleLow) {
    return candleLow > pMin && candleLow < pMax ? 1 : 0;
  }

  const overlapLow = Math.max(candleLow, pMin);
  const overlapHigh = Math.min(candleHigh, pMax);
  if (overlapHigh <= overlapLow) {
    return 0;
  }

  const fraction = (overlapHigh - overlapLow) / (candleHigh - candleLow);
  return Math.min(1, Math.max(0, fraction));
}

export function computeCandleFeeUsd(params: CandleFeeParams): number {
  if (
    !Number.isFinite(params.candleVolumeUsd) ||
    params.candleVolumeUsd <= 0 ||
    !Number.isFinite(params.feeTierBps) ||
    params.feeTierBps <= 0 ||
    !Number.isFinite(params.positionValueUsd) ||
    params.positionValueUsd <= 0 ||
    !Number.isFinite(params.poolTvlUsd) ||
    params.poolTvlUsd <= 0 ||
    !Number.isFinite(params.inRangeFraction) ||
    params.inRangeFraction <= 0
  ) {
    return 0;
  }

  const clampedRatio = Math.min(1, Math.max(0.05, params.activeLiquidityRatio));
  const concentration =
    params.concentrationMultiplier !== undefined &&
    Number.isFinite(params.concentrationMultiplier) &&
    params.concentrationMultiplier > 0
      ? Math.min(20, Math.max(1, params.concentrationMultiplier))
      : 1;
  const effectivePosValue = params.positionValueUsd * concentration;
  const activePoolTvl = Math.max(1, params.poolTvlUsd * clampedRatio);
  const share = effectivePosValue / (activePoolTvl + effectivePosValue);
  const feeRate = params.feeTierBps / 10_000;
  const overlap = Math.min(1, Math.max(0, params.inRangeFraction));

  return Math.max(0, params.candleVolumeUsd * feeRate * share * overlap);
}
