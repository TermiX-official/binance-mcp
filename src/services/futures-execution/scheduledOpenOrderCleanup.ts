import { FuturesMonitorRepository } from "../../storage/futuresRepositories.js";
import {
    FuturesScheduledOpenOrderCleanupOptions,
    FuturesScheduledOpenOrderCleanupRun,
    FuturesScheduledOpenOrderCleanupSummary
} from "../../types/futuresCleanupScheduler.js";
import { cleanupStaleFuturesOpenOrders } from "./orderMaintenance.js";
import { BinanceFuturesExecutionClient } from "./client.js";

type FetchLike = (input: string | URL, init?: RequestInit) => Promise<Response>;

type ScheduledOpenOrderCleanupDependencies = {
    repository?: FuturesMonitorRepository;
    executionClient?: BinanceFuturesExecutionClient;
    fetchFn?: FetchLike;
    sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
    now?: () => number;
    onRun?: (run: FuturesScheduledOpenOrderCleanupRun) => void;
    env?: NodeJS.ProcessEnv;
    cleanupFn?: typeof cleanupStaleFuturesOpenOrders;
};

export const DEFAULT_SCHEDULED_OPEN_ORDER_CLEANUP_OPTIONS: FuturesScheduledOpenOrderCleanupOptions = {
    intervalMs: 60_000,
    runImmediately: true
};

export async function runScheduledOpenOrderCleanup(
    options: Partial<FuturesScheduledOpenOrderCleanupOptions> = {},
    dependencies: ScheduledOpenOrderCleanupDependencies = {}
): Promise<FuturesScheduledOpenOrderCleanupSummary> {
    const config = mergeScheduledOpenOrderCleanupOptions(options);
    const sleep = dependencies.sleep ?? sleepWithAbort;
    const now = dependencies.now ?? Date.now;
    const startedAt = new Date(now()).toISOString();
    const runs: FuturesScheduledOpenOrderCleanupRun[] = [];
    const env = dependencies.env ?? process.env;
    const repository = dependencies.repository ?? new FuturesMonitorRepository();
    const cleanupFn = dependencies.cleanupFn ?? cleanupStaleFuturesOpenOrders;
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
            const runRecord: FuturesScheduledOpenOrderCleanupRun = {
                run: runCount,
                startedAt: runStartedAt,
                finishedAt: runStartedAt
            };

            try {
                runRecord.result = await cleanupFn(
                    {
                        symbol: config.symbol,
                        maxOrderAgeMs: config.maxOrderAgeMs,
                        cancelOrphanedProtectionOrders: config.cancelOrphanedProtectionOrders
                    },
                    {
                        repository,
                        executionClient: dependencies.executionClient,
                        fetchFn: dependencies.fetchFn,
                        env
                    }
                );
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
        mode: "cleanup",
        startedAt,
        finishedAt: new Date(now()).toISOString(),
        intervalMs: config.intervalMs,
        maxRuns,
        runs
    };
}

export function mergeScheduledOpenOrderCleanupOptions(
    options: Partial<FuturesScheduledOpenOrderCleanupOptions> = {}
): FuturesScheduledOpenOrderCleanupOptions {
    return {
        ...DEFAULT_SCHEDULED_OPEN_ORDER_CLEANUP_OPTIONS,
        ...options,
        intervalMs: Math.max(1_000, Math.floor(options.intervalMs ?? DEFAULT_SCHEDULED_OPEN_ORDER_CLEANUP_OPTIONS.intervalMs)),
        runImmediately: options.runImmediately ?? DEFAULT_SCHEDULED_OPEN_ORDER_CLEANUP_OPTIONS.runImmediately,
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
