import { FuturesEntryPlan, FuturesTradeSide, IndicatorSnapshot } from "../../types/futuresAnalysis.js";

export function buildEntryPlan(
    side: FuturesTradeSide,
    indicators: IndicatorSnapshot,
    markPrice: number,
    maxLeverage: number
): FuturesEntryPlan {
    const entryPrice = markPrice > 0 ? markPrice : indicators.lastClose;
    const atrBuffer = Math.max(indicators.atr14 * 1.2, entryPrice * 0.004);
    const leverage = recommendLeverage(entryPrice, atrBuffer, maxLeverage);

    if (side === "LONG") {
        const structuralStop = Math.min(indicators.support, entryPrice - atrBuffer);
        const invalidationPrice = structuralStop < entryPrice ? structuralStop : entryPrice - atrBuffer;
        const risk = entryPrice - invalidationPrice;

        return {
            entryPrice: round(entryPrice),
            entryZoneLow: round(entryPrice * 0.997),
            entryZoneHigh: round(entryPrice * 1.003),
            invalidationPrice: round(invalidationPrice),
            estimatedLiquidationPrice: round(entryPrice * (1 - (0.9 / leverage))),
            leverage,
            target1: round(entryPrice + risk * 1.5),
            target2: round(entryPrice + risk * 2.25),
            target3: round(entryPrice + risk * 3),
            riskRewardToTarget1: 1.5,
            riskRewardToTarget2: 2.25,
            stopDistancePercent: round((risk / entryPrice) * 100, 4)
        };
    }

    const structuralStop = Math.max(indicators.resistance, entryPrice + atrBuffer);
    const invalidationPrice = structuralStop > entryPrice ? structuralStop : entryPrice + atrBuffer;
    const risk = invalidationPrice - entryPrice;

    return {
        entryPrice: round(entryPrice),
        entryZoneLow: round(entryPrice * 0.997),
        entryZoneHigh: round(entryPrice * 1.003),
        invalidationPrice: round(invalidationPrice),
        estimatedLiquidationPrice: round(entryPrice * (1 + (0.9 / leverage))),
        leverage,
        target1: round(entryPrice - risk * 1.5),
        target2: round(entryPrice - risk * 2.25),
        target3: round(entryPrice - risk * 3),
        riskRewardToTarget1: 1.5,
        riskRewardToTarget2: 2.25,
        stopDistancePercent: round((risk / entryPrice) * 100, 4)
    };
}

function recommendLeverage(entryPrice: number, atrBuffer: number, maxLeverage: number): number {
    const volatilityPercent = entryPrice > 0 ? (atrBuffer / entryPrice) * 100 : 10;
    const cap = Math.max(1, Math.min(maxLeverage, 3));

    if (volatilityPercent > 5) return 1;
    if (volatilityPercent > 2.5) return Math.min(2, cap);
    return cap;
}

function round(value: number, decimals = 8): number {
    const factor = 10 ** decimals;
    return Math.round(value * factor) / factor;
}
