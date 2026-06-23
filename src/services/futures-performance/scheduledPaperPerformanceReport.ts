import { FuturesMonitorRepository } from "../../storage/futuresRepositories.js";
import { dispatchFuturesAlert } from "../alerts/futuresAlertService.js";
import type { FuturesAlertServiceOptions } from "../alerts/futuresAlertService.js";
import {
    FuturesScheduledPaperPerformanceReportOptions,
    FuturesScheduledPaperPerformanceReportRun,
    FuturesScheduledPaperPerformanceReportSummary
} from "../../types/futuresPerformanceScheduler.js";
import type {
    FuturesPaperPerformanceOptions,
    FuturesPaperPerformanceReport
} from "../../types/futuresPerformance.js";
import { getFuturesPaperPerformance } from "./paperPerformance.js";
import { formatFuturesPaperPerformanceReportAlert } from "./paperPerformanceAlert.js";

type ScheduledPaperPerformanceReportDependencies = {
    repository?: FuturesMonitorRepository;
    dispatchFn?: typeof dispatchFuturesAlert;
    reportFn?: (
        options: FuturesPaperPerformanceOptions,
        dependencies: { repository?: FuturesMonitorRepository }
    ) => Promise<FuturesPaperPerformanceReport>;
    sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
    now?: () => number;
    onRun?: (run: FuturesScheduledPaperPerformanceReportRun) => void;
    alertOptions?: Omit<FuturesAlertServiceOptions, "repository">;
};

export const DEFAULT_SCHEDULED_PAPER_PERFORMANCE_REPORT_OPTIONS: FuturesScheduledPaperPerformanceReportOptions = {
    intervalMs: 24 * 60 * 60 * 1000,
    runImmediately: true,
    windowHours: 24,
    format: "markdown"
};

export async function runScheduledPaperPerformanceReport(
    options: Partial<FuturesScheduledPaperPerformanceReportOptions> = {},
    dependencies: ScheduledPaperPerformanceReportDependencies = {}
): Promise<FuturesScheduledPaperPerformanceReportSummary> {
    const config = mergeScheduledPaperPerformanceReportOptions(options);
    const sleep = dependencies.sleep ?? sleepWithAbort;
    const now = dependencies.now ?? Date.now;
    const startedAt = new Date(now()).toISOString();
    const runs: FuturesScheduledPaperPerformanceReportRun[] = [];
    const repository = dependencies.repository ?? new FuturesMonitorRepository();
    const reportFn = dependencies.reportFn ?? getFuturesPaperPerformance;
    const dispatchFn = dependencies.dispatchFn ?? dispatchFuturesAlert;
    const maxRuns = config.maxRuns;
    let runCount = 0;

    try {
        if (!config.runImmediately) {
            await sleep(config.intervalMs, config.signal);
        }

        while (!config.signal?.aborted && (maxRuns === undefined || runCount < maxRuns)) {
            runCount += 1;
            const runStartedAtMs = now();
            const runStartedAt = new Date(runStartedAtMs).toISOString();
            const windowEndAt = runStartedAt;
            const windowStartAt = new Date(runStartedAtMs - (config.windowHours * 60 * 60 * 1000)).toISOString();
            const runRecord: FuturesScheduledPaperPerformanceReportRun = {
                run: runCount,
                startedAt: runStartedAt,
                finishedAt: runStartedAt,
                windowStartAt,
                windowEndAt
            };

            try {
                const report = await reportFn(
                    {
                        symbol: config.symbol,
                        startTime: windowStartAt,
                        endTime: windowEndAt
                    },
                    { repository }
                );
                runRecord.report = report;

                if (config.sendAlerts !== false) {
                    runRecord.deliveries = await dispatchFn(
                        formatFuturesPaperPerformanceReportAlert(report, config.format),
                        `performance-report:${windowStartAt}:${windowEndAt}`,
                        {
                            repository,
                            ...dependencies.alertOptions
                        }
                    );
                }
            } catch (error) {
                runRecord.errorMessage = error instanceof Error ? error.message : String(error);
            }

            runRecord.finishedAt = new Date(now()).toISOString();
            runs.push(runRecord);
            dependencies.onRun?.(runRecord);

            if (maxRuns !== undefined && runCount >= maxRuns) break;
            await sleep(config.intervalMs, config.signal);
        }
    } finally {
        // No persistent resources to clean up.
    }

    return {
        mode: "report",
        startedAt,
        finishedAt: new Date(now()).toISOString(),
        intervalMs: config.intervalMs,
        windowHours: config.windowHours,
        format: config.format,
        maxRuns,
        runs
    };
}

export function mergeScheduledPaperPerformanceReportOptions(
    options: Partial<FuturesScheduledPaperPerformanceReportOptions> = {}
): FuturesScheduledPaperPerformanceReportOptions {
    return {
        ...DEFAULT_SCHEDULED_PAPER_PERFORMANCE_REPORT_OPTIONS,
        ...options,
        intervalMs: Math.max(1_000, Math.floor(options.intervalMs ?? DEFAULT_SCHEDULED_PAPER_PERFORMANCE_REPORT_OPTIONS.intervalMs)),
        runImmediately: options.runImmediately ?? DEFAULT_SCHEDULED_PAPER_PERFORMANCE_REPORT_OPTIONS.runImmediately,
        windowHours: Math.max(1, Math.floor(options.windowHours ?? DEFAULT_SCHEDULED_PAPER_PERFORMANCE_REPORT_OPTIONS.windowHours)),
        maxRuns: options.maxRuns === undefined ? undefined : Math.max(1, Math.floor(options.maxRuns)),
        signal: options.signal
    };
}

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) return Promise.resolve();
    return new Promise((resolve) => {
        const timeout = setTimeout(resolve, ms);
        signal?.addEventListener("abort", () => {
            clearTimeout(timeout);
            resolve();
        }, { once: true });
    });
}
