import {
    FuturesDerivativeSnapshot,
    FuturesEntryPlan,
    FuturesSetupDetection,
    IndicatorSnapshot
} from "../../types/futuresAnalysis.js";

export function scoreFuturesSetup(
    setup: FuturesSetupDetection,
    indicators: IndicatorSnapshot,
    derivatives: FuturesDerivativeSnapshot,
    entryPlan: FuturesEntryPlan,
    minRiskReward: number
): number {
    let score = 0;

    if (setup.trendAligned) score += 15;
    else if (setup.setupType.includes("continuation")) score += 6;

    if (setup.volumeConfirmed) score += clamp((indicators.relativeVolume / 2) * 15, 5, 15);
    if (setup.momentumAligned) score += 15;

    score += clamp(Math.log10(Math.max(derivatives.openInterestUsd, 1)) * 2, 0, 15);

    const fundingMagnitude = Math.abs(derivatives.fundingRate);
    score += fundingMagnitude <= 0.0002 ? 10 : fundingMagnitude <= 0.0005 ? 7 : fundingMagnitude <= 0.001 ? 3 : 0;

    if (entryPlan.riskRewardToTarget1 >= minRiskReward) score += 10;
    else score += clamp((entryPlan.riskRewardToTarget1 / minRiskReward) * 10, 0, 8);

    const sideDepth = Math.min(derivatives.orderBookDepthUsd.bidDepth05Percent, derivatives.orderBookDepthUsd.askDepth05Percent);
    const spreadScore = derivatives.spreadPercent <= 0.02 ? 5 : derivatives.spreadPercent <= 0.05 ? 3 : 0;
    const depthScore = clamp(Math.log10(Math.max(sideDepth, 1)) - 4, 0, 5);
    score += spreadScore + depthScore;

    score += entryPlan.stopDistancePercent >= 0.4 && entryPlan.stopDistancePercent <= 8 ? 5 : 2;
    score += derivatives.markIndexDivergencePercent <= 0.05 ? 5 : derivatives.markIndexDivergencePercent <= 0.15 ? 3 : 0;

    if (!setup.matched) score = Math.min(score, 59);
    if (setup.rejectionReasons.length > 0) score -= Math.min(15, setup.rejectionReasons.length * 4);

    return round(clamp(score, 0, 100), 2);
}

export function riskLabel(score: number): string {
    if (score >= 90) return "exceptional setup";
    if (score >= 75) return "strong watch";
    if (score >= 60) return "speculative signal";
    if (score >= 40) return "watch only";
    return "reject";
}

function clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, Number.isFinite(value) ? value : 0));
}

function round(value: number, decimals: number): number {
    const factor = 10 ** decimals;
    return Math.round(value * factor) / factor;
}
