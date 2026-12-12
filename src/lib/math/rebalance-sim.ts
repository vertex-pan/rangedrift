import type { OhlcvCandle } from "@/lib/coingecko/types";
import {
  computeCandleFeeUsd,
  computeCandleInRangeFraction,
  computeConcentrationMultiplier,
  computeInitialPosition,
  computePositionAtPrice,
} from "@/lib/math/clmm";

export type StrategyId = "active_rebalance" | "lazy_hold" | "hodl";

export interface SimulationInput {
  candles: readonly OhlcvCandle[];
  capitalUsd: number;
  pMin: number;
  pMax: number;
  poolTvlUsd: number;
  feeTierBps: number;
  activeLiquidityRatio?: number;
  rebalanceTriggerHours?: number;
  slippageBps?: number;
  solanaGasCostUsd?: number;
  quotePriceUsd?: number;
}

export interface RebalanceEvent {
  ts: number;
  candleIndex: number;
  price: number;
  oldPMin: number;
  oldPMax: number;
  newPMin: number;
  newPMax: number;
  swapVolumeUsd: number;
  swapCostUsd: number;
  gasCostUsd: number;
  totalCostUsd: number;
  realizedIlDeltaUsd: number;
  capitalBeforeUsd: number;
  capitalAfterUsd: number;
}

export interface SimulationSeriesPoint {
  ts: number;
  price: number;
  activeRebalanceUsd: number;
  lazyHoldUsd: number;
  hodlUsd: number;
  activePMin: number;
  activePMax: number;
  rebalanced: boolean;
}

export interface StrategyMetrics {
  id: StrategyId;
  label: string;
  finalValueUsd: number;
  netPnlUsd: number;
  netPnlPct: number;
  feesEarnedUsd: number;
  impermanentLossUsd: number;
  rebalanceCostUsd: number;
  rebalanceCount: number;
  timeInRangePct: number;
  breakevenDays: number | null;
}

export interface MathAuditMetadata {
  entryPrice: number;
  finalPrice: number;
  candleCount: number;
  initialBaseAmount: number;
  initialQuoteUsd: number;
  initialBaseSharePct: number;
  initialQuoteSharePct: number;
  rangeMultiplier: number;
  concentrationMultiplier: number;
  totalRealizedIlDeltaUsd: number;
  activeLiquidityRatio: number;
  feeTierBps: number;
  slippageBps: number;
  rebalanceTriggerHours: number;
  solanaGasCostUsd: number;
  quotePriceUsd: number;
  benchmark5050FinalUsd: number;
  benchmark100BaseFinalUsd: number;
  formulas: {
    depositSplit: string;
    feeShare: string;
    impermanentLoss: string;
    rebalanceCost: string;
  };
}

export interface SimulationResult {
  series: SimulationSeriesPoint[];
  rebalanceEvents: RebalanceEvent[];
  strategies: {
    activeRebalance: StrategyMetrics;
    lazyHold: StrategyMetrics;
    hodl: StrategyMetrics;
  };
  winner: StrategyId;
  rebalanceTrapDetected: boolean;
  rebalanceTrapDeltaUsd: number;
  mathAudit: MathAuditMetadata;
}

export function runRebalanceSimulation(
  input: SimulationInput,
): SimulationResult {
  const { candles, capitalUsd, pMin, pMax, poolTvlUsd, feeTierBps } = input;

  if (candles.length < 2) {
    throw new RangeError("At least 2 OHLCV candles are required for replay");
  }
  if (!Number.isFinite(capitalUsd) || capitalUsd <= 0) {
    throw new RangeError("capitalUsd must be a finite positive number");
  }
  if (!Number.isFinite(pMin) || !Number.isFinite(pMax) || pMin <= 0 || pMax <= pMin) {
    throw new RangeError("Invalid range bounds: require 0 < pMin < pMax");
  }
  if (!Number.isFinite(poolTvlUsd) || poolTvlUsd <= 0) {
    throw new RangeError("poolTvlUsd must be a finite positive number");
  }
  if (!Number.isFinite(feeTierBps) || feeTierBps < 0) {
    throw new RangeError("feeTierBps must be a finite non-negative number");
  }

  const activeLiquidityRatio = Math.min(
    1,
    Math.max(0.05, input.activeLiquidityRatio ?? 1.0),
  );
  const triggerHours = Math.max(1, Math.round(input.rebalanceTriggerHours ?? 2));
  const slippageBps = Math.max(0, input.slippageBps ?? 25);
  const solanaGasCostUsd = Math.max(0, input.solanaGasCostUsd ?? 0.02);
  const quotePriceUsd =
    input.quotePriceUsd !== undefined &&
    Number.isFinite(input.quotePriceUsd) &&
    input.quotePriceUsd > 0
      ? input.quotePriceUsd
      : 1;

  const capitalQuote = capitalUsd / quotePriceUsd;
  const gasQuote = solanaGasCostUsd / quotePriceUsd;

  const entryPrice = candles[0].close;
  const initialPos = computeInitialPosition(capitalQuote, entryPrice, pMin, pMax);
  const rangeMultiplier = Math.max(1.001, Math.sqrt(pMax / pMin));
  const initialConcentration = computeConcentrationMultiplier(pMin, pMax);

  // HODL benchmark holds the exact initial token basket (x0 base + y0 quote)
  const hodlBaseAmount = initialPos.baseAmount;
  const hodlQuoteAmt = initialPos.quoteUsd;

  // Additional reference benchmarks for Inspect Math transparency
  const ref5050Base = (capitalQuote * 0.5) / entryPrice;
  const ref5050Quote = capitalQuote * 0.5;
  const ref100Base = capitalQuote / entryPrice;

  // Lazy Hold state (stationary [pMin, pMax])
  const lazyLiquidity = initialPos.liquidity;
  let lazyFeesQuote = 0;
  let lazyInRangeHours = 0;

  // Active Rebalance state
  let activeLiquidity = initialPos.liquidity;
  let curPMin = pMin;
  let curPMax = pMax;
  let segmentEntryBase = initialPos.baseAmount;
  let segmentEntryQuote = initialPos.quoteUsd;
  let activeFeesQuote = 0;
  let activeInRangeHours = 0;
  let consecutiveOutOfRange = 0;
  let totalRebalanceCostQuote = 0;
  let totalRealizedIlDeltaQuote = 0;

  const rebalanceEvents: RebalanceEvent[] = [];
  const series: SimulationSeriesPoint[] = [];

  for (let i = 0; i < candles.length; i += 1) {
    const candle = candles[i];
    const pNow = candle.close;
    const hodlQuote = hodlBaseAmount * pNow + hodlQuoteAmt;

    // 1. Lazy Hold step
    const lazySnap = computePositionAtPrice(lazyLiquidity, pNow, pMin, pMax);
    const lazyOverlap = computeCandleInRangeFraction(
      candle.low,
      candle.high,
      pMin,
      pMax,
    );
    if (lazySnap.inRange) {
      lazyInRangeHours += 1;
    }
    const lazyFeeUsdThisCandle = computeCandleFeeUsd({
      candleVolumeUsd: candle.volume,
      feeTierBps,
      positionValueUsd: lazySnap.valueUsd * quotePriceUsd,
      poolTvlUsd,
      activeLiquidityRatio,
      inRangeFraction: lazyOverlap,
      concentrationMultiplier: initialConcentration,
    });
    lazyFeesQuote += lazyFeeUsdThisCandle / quotePriceUsd;
    const lazyHoldQuote = lazySnap.valueUsd + lazyFeesQuote;

    // 2. Active Rebalance step
    let activeSnap = computePositionAtPrice(
      activeLiquidity,
      pNow,
      curPMin,
      curPMax,
    );
    const activeOverlap = computeCandleInRangeFraction(
      candle.low,
      candle.high,
      curPMin,
      curPMax,
    );
    if (activeSnap.inRange) {
      activeInRangeHours += 1;
      consecutiveOutOfRange = 0;
    } else {
      consecutiveOutOfRange += 1;
    }

    const activeConcentration = computeConcentrationMultiplier(curPMin, curPMax);
    const activeFeeUsdThisCandle = computeCandleFeeUsd({
      candleVolumeUsd: candle.volume,
      feeTierBps,
      positionValueUsd: activeSnap.valueUsd * quotePriceUsd,
      poolTvlUsd,
      activeLiquidityRatio,
      inRangeFraction: activeOverlap,
      concentrationMultiplier: activeConcentration,
    });
    activeFeesQuote += activeFeeUsdThisCandle / quotePriceUsd;

    let rebalanced = false;
    const minResidualQuote = 0.01 / quotePriceUsd;
    const canRebalance =
      consecutiveOutOfRange >= triggerHours &&
      i < candles.length - 1 &&
      activeSnap.valueUsd > gasQuote + minResidualQuote;

    if (canRebalance) {
      const oldPMin = curPMin;
      const oldPMax = curPMax;
      const newPMin = pNow / rangeMultiplier;
      const newPMax = pNow * rangeMultiplier;

      const capitalBeforeQuote = activeSnap.valueUsd;
      const targetPos = computeInitialPosition(
        capitalBeforeQuote,
        pNow,
        newPMin,
        newPMax,
      );

      const swapVolumeQuote =
        Math.abs(targetPos.baseAmount - activeSnap.baseAmount) * pNow;
      const rawSwapCostQuote =
        swapVolumeQuote * ((feeTierBps + slippageBps) / 10_000);
      const maxDeductibleQuote = Math.max(0, capitalBeforeQuote - minResidualQuote);
      const totalCostQuote = Math.min(maxDeductibleQuote, rawSwapCostQuote + gasQuote);
      const swapCostQuote = Math.max(0, totalCostQuote - gasQuote);

      const realizedIlDeltaQuote =
        capitalBeforeQuote - (segmentEntryBase * pNow + segmentEntryQuote);
      totalRealizedIlDeltaQuote += realizedIlDeltaQuote;

      const capitalAfterQuote = capitalBeforeQuote - totalCostQuote;
      const nextPos = computeInitialPosition(
        capitalAfterQuote,
        pNow,
        newPMin,
        newPMax,
      );

      activeLiquidity = nextPos.liquidity;
      curPMin = newPMin;
      curPMax = newPMax;
      segmentEntryBase = nextPos.baseAmount;
      segmentEntryQuote = nextPos.quoteUsd;
      consecutiveOutOfRange = 0;
      totalRebalanceCostQuote += totalCostQuote;
      rebalanced = true;

      activeSnap = computePositionAtPrice(
        activeLiquidity,
        pNow,
        curPMin,
        curPMax,
      );

      rebalanceEvents.push({
        ts: candle.ts,
        candleIndex: i,
        price: pNow,
        oldPMin,
        oldPMax,
        newPMin,
        newPMax,
        swapVolumeUsd: swapVolumeQuote * quotePriceUsd,
        swapCostUsd: swapCostQuote * quotePriceUsd,
        gasCostUsd: gasQuote * quotePriceUsd,
        totalCostUsd: totalCostQuote * quotePriceUsd,
        realizedIlDeltaUsd: realizedIlDeltaQuote * quotePriceUsd,
        capitalBeforeUsd: capitalBeforeQuote * quotePriceUsd,
        capitalAfterUsd: capitalAfterQuote * quotePriceUsd,
      });
    }

    const activeRebalanceQuote = activeSnap.valueUsd + activeFeesQuote;

    series.push({
      ts: candle.ts,
      price: pNow,
      activeRebalanceUsd: activeRebalanceQuote * quotePriceUsd,
      lazyHoldUsd: lazyHoldQuote * quotePriceUsd,
      hodlUsd: hodlQuote * quotePriceUsd,
      activePMin: curPMin,
      activePMax: curPMax,
      rebalanced,
    });
  }

  const finalPoint = series[series.length - 1];
  const finalPrice = finalPoint.price;
  const totalCandles = candles.length;

  const lazyFinalSnap = computePositionAtPrice(
    lazyLiquidity,
    finalPrice,
    pMin,
    pMax,
  );
  const activeFinalSnap = computePositionAtPrice(
    activeLiquidity,
    finalPrice,
    curPMin,
    curPMax,
  );

  const hodlFinalUsd = finalPoint.hodlUsd;
  const lazyFinalUsd = finalPoint.lazyHoldUsd;
  const activeFinalUsd = finalPoint.activeRebalanceUsd;
  const lazyFeesUsd = lazyFeesQuote * quotePriceUsd;
  const activeFeesUsd = activeFeesQuote * quotePriceUsd;
  const totalRebalanceCostUsd = totalRebalanceCostQuote * quotePriceUsd;
  const totalRealizedIlDeltaUsd = totalRealizedIlDeltaQuote * quotePriceUsd;

  // Exact identities:
  // lazyHold.finalValue - hodl.finalValue === lazyFees + lazyIL
  // active.finalValue - hodl.finalValue === activeFees + activeIL - totalRebalanceCost
  const lazyIlUsd = lazyFinalSnap.valueUsd * quotePriceUsd - hodlFinalUsd;
  const activeIlUsd =
    activeFinalSnap.valueUsd * quotePriceUsd + totalRebalanceCostUsd - hodlFinalUsd;

  const windowDays = Math.max(1 / 24, totalCandles / 24);
  const computeBreakevenDays = (
    feesUsd: number,
    ilUsd: number,
    rebCostUsd: number,
  ): number | null => {
    const dragUsd = Math.max(0, -ilUsd) + Math.max(0, rebCostUsd);
    if (dragUsd <= 0) return 0;
    if (feesUsd <= 0) return null;
    const dailyFeeRate = feesUsd / windowDays;
    if (dailyFeeRate <= 0) return null;
    return Number((dragUsd / dailyFeeRate).toFixed(1));
  };

  const activeMetrics: StrategyMetrics = {
    id: "active_rebalance",
    label: "Active Rebalance",
    finalValueUsd: activeFinalUsd,
    netPnlUsd: activeFinalUsd - capitalUsd,
    netPnlPct: ((activeFinalUsd - capitalUsd) / capitalUsd) * 100,
    feesEarnedUsd: activeFeesUsd,
    impermanentLossUsd: activeIlUsd,
    rebalanceCostUsd: totalRebalanceCostUsd,
    rebalanceCount: rebalanceEvents.length,
    timeInRangePct: (activeInRangeHours / totalCandles) * 100,
    breakevenDays: computeBreakevenDays(activeFeesUsd, activeIlUsd, totalRebalanceCostUsd),
  };

  const lazyMetrics: StrategyMetrics = {
    id: "lazy_hold",
    label: "Lazy Hold",
    finalValueUsd: lazyFinalUsd,
    netPnlUsd: lazyFinalUsd - capitalUsd,
    netPnlPct: ((lazyFinalUsd - capitalUsd) / capitalUsd) * 100,
    feesEarnedUsd: lazyFeesUsd,
    impermanentLossUsd: lazyIlUsd,
    rebalanceCostUsd: 0,
    rebalanceCount: 0,
    timeInRangePct: (lazyInRangeHours / totalCandles) * 100,
    breakevenDays: computeBreakevenDays(lazyFeesUsd, lazyIlUsd, 0),
  };

  const hodlMetrics: StrategyMetrics = {
    id: "hodl",
    label: "Pure HODL",
    finalValueUsd: hodlFinalUsd,
    netPnlUsd: hodlFinalUsd - capitalUsd,
    netPnlPct: ((hodlFinalUsd - capitalUsd) / capitalUsd) * 100,
    feesEarnedUsd: 0,
    impermanentLossUsd: 0,
    rebalanceCostUsd: 0,
    rebalanceCount: 0,
    timeInRangePct: 0,
    breakevenDays: null,
  };

  const allStrategies = [activeMetrics, lazyMetrics, hodlMetrics];
  allStrategies.sort((a, b) => b.finalValueUsd - a.finalValueUsd);
  const winner = allStrategies[0].id;

  const rebalanceTrapDeltaUsd = activeFinalUsd - lazyFinalUsd;
  const rebalanceTrapDetected =
    rebalanceEvents.length > 0 && activeFinalUsd < lazyFinalUsd;

  return {
    series,
    rebalanceEvents,
    strategies: {
      activeRebalance: activeMetrics,
      lazyHold: lazyMetrics,
      hodl: hodlMetrics,
    },
    winner,
    rebalanceTrapDetected,
    rebalanceTrapDeltaUsd,
    mathAudit: {
      entryPrice,
      finalPrice,
      candleCount: totalCandles,
      initialBaseAmount: initialPos.baseAmount,
      initialQuoteUsd: initialPos.quoteUsd * quotePriceUsd,
      initialBaseSharePct: initialPos.baseSharePct,
      initialQuoteSharePct: initialPos.quoteSharePct,
      rangeMultiplier,
      concentrationMultiplier: Number(initialConcentration.toFixed(2)),
      totalRealizedIlDeltaUsd,
      activeLiquidityRatio,
      feeTierBps,
      slippageBps,
      rebalanceTriggerHours: triggerHours,
      solanaGasCostUsd,
      quotePriceUsd,
      benchmark5050FinalUsd: (ref5050Base * finalPrice + ref5050Quote) * quotePriceUsd,
      benchmark100BaseFinalUsd: ref100Base * finalPrice * quotePriceUsd,
      formulas: {
        depositSplit:
          "L = capital / ((1/sqrt(P0) - 1/sqrt(P_max))*P0 + (sqrt(P0) - sqrt(P_min)))",
        feeShare:
          "conc = clamp(1 / (1 - (P_min/P_max)^0.25), 1, 12); fee_t = volume_t * (feeBps / 10000) * ((posValue * conc) / (TVL * activeLiqRatio + posValue * conc)) * overlap_t",
        impermanentLoss:
          "IL(P) = LP_principal(P) - (x0 * P + y0); LazyHold - HODL = Fees + IL",
        rebalanceCost:
          "cost = |x_target - x_old| * P * ((feeBps + slippageBps) / 10000) + solanaGasUsd",
      },
    },
  };
}
