import { FuturesOpenOrderCleanupResult } from "./futuresExecution.js";

export type FuturesScheduledOpenOrderCleanupOptions = {
    symbol?: string;
    intervalMs: number;
    runImmediately: boolean;
    maxRuns?: number;
    signal?: AbortSignal;
    maxOrderAgeMs?: number;
    cancelOrphanedProtectionOrders?: boolean;
};

export type FuturesScheduledOpenOrderCleanupRun = {
    run: number;
    startedAt: string;
    finishedAt: string;
    result?: FuturesOpenOrderCleanupResult;
    errorMessage?: string;
};

export type FuturesScheduledOpenOrderCleanupSummary = {
    mode: "cleanup";
    startedAt: string;
    finishedAt: string;
    intervalMs: number;
    maxRuns?: number;
    runs: FuturesScheduledOpenOrderCleanupRun[];
};
