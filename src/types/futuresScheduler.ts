import { FuturesMonitorOpenPositionsResult, FuturesPositionMonitorConfig } from "./futuresMonitoring.js";
export type FuturesScheduledMonitorOptions = Partial<FuturesPositionMonitorConfig> & {
    symbol?: string;
    sendAlerts?: boolean;
    intervalMs: number;
    runImmediately: boolean;
    maxRuns?: number;
    signal?: AbortSignal;
};

export type FuturesScheduledMonitorRun = {
    run: number;
    startedAt: string;
    finishedAt: string;
    result?: FuturesMonitorOpenPositionsResult;
    errorMessage?: string;
};

export type FuturesScheduledMonitorSummary = {
    mode: "paper";
    startedAt: string;
    finishedAt: string;
    intervalMs: number;
    maxRuns?: number;
    runs: FuturesScheduledMonitorRun[];
};
