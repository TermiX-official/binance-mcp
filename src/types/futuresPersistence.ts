import {
    FuturesEntryPlan,
    FuturesSymbolAnalysisResult,
    FuturesTradeSide
} from "./futuresAnalysis.js";
import { FuturesAlertDeliveryRecord } from "./futuresAlerts.js";
import { FuturesExecutionAuditRecord } from "./futuresExecution.js";

export type FuturesPositionStatus = "OPEN" | "CLOSED";

export type FuturesPositionEventType =
    | "OPENED"
    | "HELD"
    | "TARGET_HIT"
    | "TARGET_1_HIT"
    | "TARGET_2_HIT"
    | "TARGET_3_HIT"
    | "STOP_HIT"
    | "TRAILING_STOP_MOVED"
    | "FUNDING_WARNING"
    | "LIQUIDATION_BUFFER_DANGEROUS"
    | "SPREAD_WIDENED"
    | "VOLUME_DECAY"
    | "OPEN_INTEREST_DIVERGENCE"
    | "STALE_DATA"
    | "TIME_EXIT"
    | "MONITOR_ERROR"
    | "CLOSED";

export type StoredFuturesAnalysis = {
    id: string;
    symbol: string;
    analyzedAt: string;
    storedAt: string;
    result: FuturesSymbolAnalysisResult;
};

export type FuturesEntrySignalRecord = {
    id: string;
    analysisId: string;
    symbol: string;
    side: FuturesTradeSide;
    score: number;
    riskLabel: string;
    setupType: string;
    entryPlan: FuturesEntryPlan;
    reasons: string[];
    warnings: string[];
    rejectionReasons: string[];
    status: "PUBLISHED";
    createdAt: string;
};

export type FuturesPaperPositionRecord = {
    id: string;
    signalId: string;
    analysisId: string;
    symbol: string;
    side: FuturesTradeSide;
    status: FuturesPositionStatus;
    entryPrice: number;
    entryZoneLow: number;
    entryZoneHigh: number;
    invalidationPrice: number;
    estimatedLiquidationPrice: number;
    leverage: number;
    target1: number;
    target2: number;
    target3: number;
    openedAt: string;
    updatedAt: string;
    closedAt?: string;
};

export type FuturesPositionEventRecord = {
    id: string;
    positionId: string;
    signalId: string;
    eventType: FuturesPositionEventType;
    price: number;
    markPrice: number;
    payload: Record<string, unknown>;
    createdAt: string;
};

export type FuturesMonitorStoreSchema = {
    version: 1;
    analyses: StoredFuturesAnalysis[];
    entrySignals: FuturesEntrySignalRecord[];
    paperPositions: FuturesPaperPositionRecord[];
    positionEvents: FuturesPositionEventRecord[];
    alertDeliveries: FuturesAlertDeliveryRecord[];
    executionAuditLogs: FuturesExecutionAuditRecord[];
};

export type PublishPaperSignalOptions = {
    side: FuturesTradeSide;
    minScore: number;
    allowWatchOnly?: boolean;
};

export type PublishPaperSignalResult = {
    analysis: StoredFuturesAnalysis;
    signal: FuturesEntrySignalRecord;
    position: FuturesPaperPositionRecord;
    event: FuturesPositionEventRecord;
};

export type AddPositionEventInput = {
    positionId: string;
    eventType: FuturesPositionEventType;
    price: number;
    markPrice: number;
    payload: Record<string, unknown>;
    closePosition?: boolean;
};

export type AddPositionEventResult = {
    position: FuturesPaperPositionRecord;
    event: FuturesPositionEventRecord;
};
