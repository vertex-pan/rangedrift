import type { OhlcvCandle } from "@/lib/coingecko/types";

export type PresetId = "tight" | "balanced" | "wide";

export interface RangePreset {
  id: PresetId;
  label: string;
  halfWidthPct: number;
  pMin: number;
  pMax: number;
}

export interface VolatilityPresetsResult {
  hourlyVolPct: number;
  weeklyVolPct: number;
  annualizedVolPct: number;
  presets: {
    tight: RangePreset;
    balanced: RangePreset;
    wide: RangePreset;
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function buildLogSymmetricPreset(
  id: PresetId,
  label: string,
  currentPrice: number,
  halfWidthDecimal: number,
): RangePreset {
  const ratio = 1 + halfWidthDecimal;
  return {
    id,
    label,
    halfWidthPct: Number((halfWidthDecimal * 100).toFixed(2)),
    pMin: currentPrice / ratio,
    pMax: currentPrice * ratio,
  };
}

export function computeVolatilityPresets(
  candles: readonly OhlcvCandle[],
  currentPrice: number,
): VolatilityPresetsResult {
  if (!Number.isFinite(currentPrice) || currentPrice <= 0) {
    throw new RangeError("currentPrice must be a finite positive number");
  }

  const logReturns: number[] = [];
  for (let i = 1; i < candles.length; i += 1) {
    const prev = candles[i - 1]?.close;
    const curr = candles[i]?.close;
    if (
      Number.isFinite(prev) &&
      Number.isFinite(curr) &&
      prev > 0 &&
      curr > 0
    ) {
      logReturns.push(Math.log(curr / prev));
    }
  }

  let sigmaHourly = 0;
  if (logReturns.length >= 2) {
    const mean =
      logReturns.reduce((acc, r) => acc + r, 0) / logReturns.length;
    const variance =
      logReturns.reduce((acc, r) => acc + (r - mean) ** 2, 0) /
      (logReturns.length - 1);
    sigmaHourly = Math.sqrt(Math.max(0, variance));
  } else if (logReturns.length === 1) {
    sigmaHourly = Math.abs(logReturns[0]);
  }

  const horizonHours = Math.min(168, Math.max(24, candles.length));
  const sigmaWeekly = sigmaHourly * Math.sqrt(horizonHours);
  const sigmaAnnualized = sigmaHourly * Math.sqrt(24 * 365);

  const tightDec = clamp(0.75 * sigmaWeekly, 0.03, 0.3);
  const balancedDec = clamp(
    Math.max(1.5 * sigmaWeekly, tightDec + 0.03),
    0.06,
    0.45,
  );
  const wideDec = clamp(
    Math.max(2.5 * sigmaWeekly, balancedDec + 0.06),
    0.12,
    0.6,
  );

  return {
    hourlyVolPct: Number((sigmaHourly * 100).toFixed(3)),
    weeklyVolPct: Number((sigmaWeekly * 100).toFixed(2)),
    annualizedVolPct: Number((sigmaAnnualized * 100).toFixed(2)),
    presets: {
      tight: buildLogSymmetricPreset("tight", "Tight", currentPrice, tightDec),
      balanced: buildLogSymmetricPreset(
        "balanced",
        "Balanced",
        currentPrice,
        balancedDec,
      ),
      wide: buildLogSymmetricPreset("wide", "Wide", currentPrice, wideDec),
    },
  };
}
