import { FuturesPaperPositionRecord, FuturesPositionEventRecord, FuturesPositionEventType } from "./futuresPersistence.js";

export type FuturesPositionMarketSnapshot = {
    symbol: string;
    lastPrice: number;
    markPrice: number;
    indexPrice: number;
    bidPrice: number;
    askPrice: number;
    spreadPercent: number;
    fundingRate: number;
    nextFundingTime: number;
    marketDataSource: "websocket" | "rest";
    restFallbackReason?: string;
    streamSnapshotAgeMs?: number;
    sourceTime: number;
    marketDataAgeMs: number;
    openInterest?: number;
    entryOpenInterest?: number;
    openInterestChangePercent?: number;
    latestKlineVolume?: number;
    averageKlineVolume?: number;
    relativeVolume?: number;
    latestKlineCloseTime?: number;
    latestKlineAgeMs?: number;
    capturedAt: string;
};

export type FuturesPositionMonitorConfig = {
    fundingWarningAbsRate: number;
    liquidationBufferWarningPercent: number;
    maxSpreadPercent: number;
    volumeDecayRelativeVolume: number;
    openInterestDivergencePercent: number;
    staleDataMaxAgeMs: number;
    maxHoldMinutes: number;
    preferStreamData: boolean;
    streamDataMaxAgeMs: number;
    closeOnStop: boolean;
    closeOnTarget: boolean;
    closeOnStaleData: boolean;
    closeOnMaxHold: boolean;
    closeOnSpreadWidening: boolean;
    closeOnVolumeDecay: boolean;
    closeOnOpenInterestDivergence: boolean;
    maxEventsPerRun: number;
};

export type FuturesPositionDecision = {
    eventType: FuturesPositionEventType;
    shouldClose: boolean;
    reason: string;
    price: number;
    markPrice: number;
    pnlPercent: number;
    leveragedPnlPercent: number;
    liquidationBufferPercent: number;
    payload: Record<string, unknown>;
};

export type FuturesPositionMonitorResult = {
    position: FuturesPaperPositionRecord;
    market: FuturesPositionMarketSnapshot;
    events: FuturesPositionEventRecord[];
    closed: boolean;
};

export type FuturesMonitorOpenPositionsResult = {
    monitoredAt: string;
    mode: "paper";
    count: number;
    results: FuturesPositionMonitorResult[];
};
