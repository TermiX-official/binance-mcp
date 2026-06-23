import {
    FuturesDerivativeSnapshot,
    FuturesSetupDetection,
    FuturesTradeSide,
    IndicatorSnapshot
} from "../../types/futuresAnalysis.js";

export function detectSetup(
    side: FuturesTradeSide,
    indicators: IndicatorSnapshot,
    trendIndicators: IndicatorSnapshot,
    derivatives: FuturesDerivativeSnapshot
): FuturesSetupDetection {
    const reasons: string[] = [];
    const warnings: string[] = [];
    const rejectionReasons: string[] = [];

    const trendAligned = side === "LONG"
        ? indicators.ema9 > indicators.ema21 && indicators.ema21 > indicators.ema50 && trendIndicators.lastClose > trendIndicators.ema50
        : indicators.ema9 < indicators.ema21 && indicators.ema21 < indicators.ema50 && trendIndicators.lastClose < trendIndicators.ema50;

    const momentumAligned = side === "LONG"
        ? indicators.rsi14 >= 50 && indicators.rsi14 <= 85 && indicators.macd.histogram > 0
        : indicators.rsi14 <= 50 && indicators.rsi14 >= 15 && indicators.macd.histogram < 0;

    const volumeConfirmed = indicators.relativeVolume >= 1.15;

    const breakoutConfirmed = side === "LONG"
        ? indicators.lastClose > indicators.resistance && volumeConfirmed
        : indicators.lastClose < indicators.support && volumeConfirmed;

    const pullbackConfirmed = side === "LONG"
        ? indicators.lastClose > indicators.ema50 && indicators.previousClose <= indicators.ema21 && indicators.lastClose > indicators.ema21
        : indicators.lastClose < indicators.ema50 && indicators.previousClose >= indicators.ema21 && indicators.lastClose < indicators.ema21;

    const fundingOk = side === "LONG"
        ? derivatives.fundingRate <= 0.0005
        : derivatives.fundingRate >= -0.0005;

    const openInterestOk = derivatives.openInterestUsd >= 5_000_000;
    const derivativesConfirmed = fundingOk && openInterestOk && derivatives.markIndexDivergencePercent <= 0.15;

    if (trendAligned) reasons.push(`${side.toLowerCase()} trend alignment across primary and trend intervals`);
    else rejectionReasons.push("trend alignment is weak");

    if (momentumAligned) reasons.push(`${side.toLowerCase()} momentum confirmed by RSI and MACD`);
    else rejectionReasons.push("momentum confirmation is weak");

    if (volumeConfirmed) reasons.push(`relative volume ${indicators.relativeVolume.toFixed(2)}x`);
    else rejectionReasons.push("relative volume is below confirmation threshold");

    if (breakoutConfirmed) reasons.push(side === "LONG" ? "close broke above recent resistance" : "close broke below recent support");
    if (pullbackConfirmed) reasons.push(side === "LONG" ? "pullback reclaimed EMA support" : "pullback rejected EMA resistance");

    if (!fundingOk) warnings.push(`funding is hostile for ${side.toLowerCase()} at ${(derivatives.fundingRate * 100).toFixed(4)}%`);
    if (side === "LONG" && indicators.rsi14 > 78) warnings.push(`RSI is stretched at ${indicators.rsi14.toFixed(2)}`);
    if (side === "SHORT" && indicators.rsi14 < 22) warnings.push(`RSI is stretched at ${indicators.rsi14.toFixed(2)}`);
    if (!openInterestOk) rejectionReasons.push("open interest is below futures threshold");
    if (derivatives.markIndexDivergencePercent > 0.15) rejectionReasons.push("mark/index divergence is too high");
    if (derivatives.spreadPercent > 0.05) warnings.push(`spread is elevated at ${derivatives.spreadPercent.toFixed(4)}%`);

    const matched = trendAligned
        && momentumAligned
        && volumeConfirmed
        && derivativesConfirmed
        && (breakoutConfirmed || pullbackConfirmed || continuationConfirmed(side, indicators));

    const setupType = getSetupType(side, breakoutConfirmed, pullbackConfirmed, trendAligned, momentumAligned);

    return {
        side,
        setupType,
        matched,
        trendAligned,
        momentumAligned,
        volumeConfirmed,
        breakoutConfirmed,
        pullbackConfirmed,
        derivativesConfirmed,
        reasons,
        warnings,
        rejectionReasons
    };
}

function continuationConfirmed(side: FuturesTradeSide, indicators: IndicatorSnapshot): boolean {
    return side === "LONG"
        ? indicators.lastClose > indicators.ema21 && indicators.ema21 > indicators.ema50
        : indicators.lastClose < indicators.ema21 && indicators.ema21 < indicators.ema50;
}

function getSetupType(
    side: FuturesTradeSide,
    breakoutConfirmed: boolean,
    pullbackConfirmed: boolean,
    trendAligned: boolean,
    momentumAligned: boolean
): string {
    if (side === "LONG") {
        if (breakoutConfirmed) return "volume breakout long";
        if (pullbackConfirmed) return "trend pullback long";
        if (trendAligned && momentumAligned) return "trend continuation long";
        return "no long setup";
    }

    if (breakoutConfirmed) return "breakdown short";
    if (pullbackConfirmed) return "trend pullback short";
    if (trendAligned && momentumAligned) return "trend continuation short";
    return "no short setup";
}
