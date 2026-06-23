import { FuturesTradeSide } from "./futuresAnalysis.js";
import { FuturesPositionEventType } from "./futuresPersistence.js";

export type FuturesPaperPerformanceOptions = {
    symbol?: string;
    startTime?: string;
    endTime?: string;
};

export type FuturesPaperPerformanceOutputFormat = "json" | "markdown" | "csv";

export type FuturesPerformanceBucket = {
    key: string;
    trades: number;
    closedTrades: number;
    wins: number;
    losses: number;
    winRatePercent: number;
    averagePnlPercent: number;
    totalPnlPercent: number;
    bestPnlPercent: number;
    worstPnlPercent: number;
};

export type FuturesExitReasonSummary = {
    eventType: FuturesPositionEventType;
    count: number;
};

export type FuturesAlertDeliverySummary = {
    total: number;
    sent: number;
    failed: number;
    skipped: number;
};

export type FuturesPaperPerformanceFundingSummary = {
    estimatedImpactPercent: number;
    estimatedCostPercent: number;
};

export type FuturesPaperPerformanceTradeReview = {
    positionId: string;
    signalId: string;
    analysisId: string;
    symbol: string;
    side: FuturesTradeSide;
    setupType: string;
    signalScore: number;
    riskLabel: string;
    signalReasons: string[];
    signalWarnings: string[];
    signalRejectionReasons: string[];
    openedAt: string;
    closedAt: string;
    holdMinutes: number;
    entryPrice: number;
    exitPrice: number;
    markPrice: number;
    exitEventType: FuturesPositionEventType;
    exitReason: string;
    pnlPercent: number;
    leveragedPnlPercent: number;
    fundingRate: number;
    estimatedFundingImpactPercent: number;
    estimatedFundingCostPercent: number;
};

export type FuturesPaperPerformanceReport = {
    generatedAt: string;
    mode: "paper";
    filters: FuturesPaperPerformanceOptions;
    totals: {
        signals: number;
        positions: number;
        openPositions: number;
        closedPositions: number;
        wins: number;
        losses: number;
        breakeven: number;
        winRatePercent: number;
        averagePnlPercent: number;
        averageLeveragedPnlPercent: number;
        totalPnlPercent: number;
        totalLeveragedPnlPercent: number;
        bestPnlPercent: number;
        worstPnlPercent: number;
        maxDrawdownPercent: number;
        averageHoldMinutes: number;
    };
    bySide: FuturesPerformanceBucket[];
    bySetupType: FuturesPerformanceBucket[];
    exitReasons: FuturesExitReasonSummary[];
    alertDeliveries: FuturesAlertDeliverySummary;
    funding: FuturesPaperPerformanceFundingSummary;
    tradeReviews: FuturesPaperPerformanceTradeReview[];
    falsePositiveReviews: FuturesPaperPerformanceTradeReview[];
};
