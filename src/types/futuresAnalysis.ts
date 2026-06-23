import { Candle } from "./binanceFutures.js";

export type FuturesTradeSide = "LONG" | "SHORT";

export type FuturesAnalysisConfig = {
    interval: "1m" | "3m" | "5m" | "15m" | "30m" | "1h" | "2h" | "4h";
    trendInterval: "15m" | "30m" | "1h" | "2h" | "4h" | "1d";
    candleLimit: number;
    maxSpreadPercent: number;
    maxAbsFundingRate: number;
    maxMarkIndexDivergencePercent: number;
    minOpenInterestUsd: number;
    minRiskReward: number;
    maxLeverage: number;
};

export type MacdSnapshot = {
    macd: number;
    signal: number;
    histogram: number;
};

export type IndicatorSnapshot = {
    lastClose: number;
    previousClose: number;
    ema9: number;
    ema21: number;
    ema50: number;
    ema200: number;
    rsi14: number;
    macd: MacdSnapshot;
    atr14: number;
    volumeSma20: number;
    relativeVolume: number;
    support: number;
    resistance: number;
    candles: number;
};

export type FuturesDerivativeSnapshot = {
    symbol: string;
    lastPrice: number;
    markPrice: number;
    indexPrice: number;
    bidPrice: number;
    askPrice: number;
    spreadPercent: number;
    markIndexDivergencePercent: number;
    fundingRate: number;
    nextFundingTime: number;
    openInterest: number;
    openInterestUsd: number;
    quoteVolume24h: number;
    trades24h: number;
    priceChangePercent24h: number;
    orderBookDepthUsd: {
        bidDepth05Percent: number;
        askDepth05Percent: number;
        bidDepth1Percent: number;
        askDepth1Percent: number;
    };
};

export type FuturesEntryPlan = {
    entryPrice: number;
    entryZoneLow: number;
    entryZoneHigh: number;
    invalidationPrice: number;
    estimatedLiquidationPrice: number;
    leverage: number;
    target1: number;
    target2: number;
    target3: number;
    riskRewardToTarget1: number;
    riskRewardToTarget2: number;
    stopDistancePercent: number;
};

export type FuturesSetupDetection = {
    side: FuturesTradeSide;
    setupType: string;
    matched: boolean;
    trendAligned: boolean;
    momentumAligned: boolean;
    volumeConfirmed: boolean;
    breakoutConfirmed: boolean;
    pullbackConfirmed: boolean;
    derivativesConfirmed: boolean;
    reasons: string[];
    warnings: string[];
    rejectionReasons: string[];
};

export type FuturesSideAnalysis = FuturesSetupDetection & {
    score: number;
    riskLabel: string;
    entryPlan: FuturesEntryPlan;
};

export type FuturesSymbolAnalysisResult = {
    analyzedAt: string;
    mode: "paper";
    symbol: string;
    interval: FuturesAnalysisConfig["interval"];
    trendInterval: FuturesAnalysisConfig["trendInterval"];
    config: FuturesAnalysisConfig;
    indicators: IndicatorSnapshot;
    trendIndicators: IndicatorSnapshot;
    derivatives: FuturesDerivativeSnapshot;
    long: FuturesSideAnalysis;
    short: FuturesSideAnalysis;
};

export type AnalysisInput = {
    candles: Candle[];
    trendCandles: Candle[];
    derivatives: FuturesDerivativeSnapshot;
    config: FuturesAnalysisConfig;
};
