import type { FuturesAlertSendResult } from "./futuresAlerts.js";
import type {
    FuturesPaperPerformanceReport,
    FuturesPaperPerformanceOutputFormat
} from "./futuresPerformance.js";

export type FuturesScheduledPaperPerformanceReportOptions = {
    symbol?: string;
    intervalMs: number;
    runImmediately: boolean;
    windowHours: number;
    format: FuturesPaperPerformanceOutputFormat;
    sendAlerts?: boolean;
    maxRuns?: number;
    signal?: AbortSignal;
};

export type FuturesScheduledPaperPerformanceReportRun = {
    run: number;
    startedAt: string;
    finishedAt: string;
    windowStartAt: string;
    windowEndAt: string;
    report?: FuturesPaperPerformanceReport;
    deliveries?: FuturesAlertSendResult[];
    errorMessage?: string;
};

export type FuturesScheduledPaperPerformanceReportSummary = {
    mode: "report";
    startedAt: string;
    finishedAt: string;
    intervalMs: number;
    windowHours: number;
    format: FuturesPaperPerformanceOutputFormat;
    maxRuns?: number;
    runs: FuturesScheduledPaperPerformanceReportRun[];
};
