import { FuturesPaperPositionRecord, FuturesPositionEventRecord } from "./futuresPersistence.js";

export type FuturesManualCloseOptions = {
    positionId: string;
    reason: string;
    price?: number;
    markPrice?: number;
    sendAlerts?: boolean;
};

export type FuturesManualCloseResult = {
    status: "closed";
    mode: "paper";
    position: FuturesPaperPositionRecord;
    event: FuturesPositionEventRecord;
};

export type FuturesRiskSummaryOptions = {
    symbol?: string;
    liquidationBufferDangerPercent: number;
};

export type FuturesOpenPositionRisk = {
    positionId: string;
    symbol: string;
    side: "LONG" | "SHORT";
    status: "OPEN";
    entryPrice: number;
    currentMarkPrice: number;
    leverage: number;
    entryExposure: number;
    leveragedExposure: number;
    pnlPercent: number;
    leveragedPnlPercent: number;
    stopDistancePercent: number;
    liquidationBufferPercent: number;
    lastEventType?: string;
    lastEventAt?: string;
};

export type FuturesRiskSummary = {
    generatedAt: string;
    mode: "paper";
    filters: {
        symbol?: string;
        liquidationBufferDangerPercent: number;
    };
    totals: {
        openPositions: number;
        openLongs: number;
        openShorts: number;
        entryExposure: number;
        leveragedExposure: number;
        averageLeverage: number;
        estimatedOpenPnlPercent: number;
        estimatedOpenLeveragedPnlPercent: number;
        dangerousLiquidationBufferCount: number;
    };
    closestToStop: FuturesOpenPositionRisk[];
    closestToLiquidation: FuturesOpenPositionRisk[];
    positions: FuturesOpenPositionRisk[];
};
