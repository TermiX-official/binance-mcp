import { BinanceFuturesClient } from "../binance-futures/client.js";
import {
    BinanceFuturesStreamManager,
    BinanceFuturesStreamManagerOptions
} from "../binance-futures/streamManager.js";
import { FuturesMonitorRepository } from "../../storage/futuresRepositories.js";
import {
    FuturesScheduledMonitorOptions,
    FuturesScheduledMonitorRun,
    FuturesScheduledMonitorSummary
} from "../../types/futuresScheduler.js";
import { FuturesAlertServiceOptions } from "../alerts/futuresAlertService.js";
import { monitorOpenFuturesPositions, StreamSnapshotProvider } from "./positionMonitor.js";
import { FuturesMonitorOpenPositionsResult, FuturesPositionMonitorConfig } from "../../types/futuresMonitoring.js";

type ManagedFuturesStreamManager = StreamSnapshotProvider & {
    start: () => unknown;
    stop: () => void;
    pollFallbackOnce?: (symbols?: string[]) => Promise<unknown>;
};

type ManagedStreamState = {
    manager?: ManagedFuturesStreamManager;
    symbols: string[];
};

type ScheduledMonitorDependencies = {
    client?: BinanceFuturesClient;
    repository?: FuturesMonitorRepository;
    streamManager?: StreamSnapshotProvider;
    streamManagerFactory?: (options: BinanceFuturesStreamManagerOptions) => ManagedFuturesStreamManager;
    alertOptions?: Omit<FuturesAlertServiceOptions, "repository">;
    sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
    now?: () => number;
    onRun?: (run: FuturesScheduledMonitorRun) => void;
    monitorFn?: (
        options: Partial<FuturesPositionMonitorConfig> & { symbol?: string; sendAlerts?: boolean },
        dependencies: {
            client?: BinanceFuturesClient;
            repository?: FuturesMonitorRepository;
            streamManager?: StreamSnapshotProvider;
            alertOptions?: Omit<FuturesAlertServiceOptions, "repository">;
        }
    ) => Promise<FuturesMonitorOpenPositionsResult>;
};

export const DEFAULT_SCHEDULED_MONITOR_OPTIONS: FuturesScheduledMonitorOptions = {
    intervalMs: 60_000,
    runImmediately: true
};

export async function runScheduledPaperMonitor(
    options: Partial<FuturesScheduledMonitorOptions> = {},
    dependencies: ScheduledMonitorDependencies = {}
): Promise<FuturesScheduledMonitorSummary> {
    const config = mergeScheduledMonitorOptions(options);
    const sleep = dependencies.sleep ?? sleepWithAbort;
    const now = dependencies.now ?? Date.now;
    const startedAt = new Date(now()).toISOString();
    const runs: FuturesScheduledMonitorRun[] = [];
    const client = dependencies.client ?? new BinanceFuturesClient();
    const repository = dependencies.repository ?? new FuturesMonitorRepository();
    const maxRuns = config.maxRuns;
    let managedStreamState: ManagedStreamState = { symbols: [] };
    let runCount = 0;

    try {
        if (!config.runImmediately) {
            await sleep(config.intervalMs, config.signal);
        }

        while (!config.signal?.aborted && (maxRuns === undefined || runCount < maxRuns)) {
            runCount += 1;
            const runStartedAtMs = now();
            const runStartedAt = new Date(runStartedAtMs).toISOString();
            const runRecord: FuturesScheduledMonitorRun = {
                run: runCount,
                startedAt: runStartedAt,
                finishedAt: runStartedAt
            };
            managedStreamState = await refreshManagedStreamManager(
                config,
                repository,
                client,
                managedStreamState,
                dependencies.streamManager,
                dependencies.streamManagerFactory
            );
            const streamManager = dependencies.streamManager ?? managedStreamState.manager;

            try {
                const monitorOptions = omitUndefined({
                    symbol: config.symbol,
                    sendAlerts: config.sendAlerts,
                    fundingWarningAbsRate: config.fundingWarningAbsRate,
                    liquidationBufferWarningPercent: config.liquidationBufferWarningPercent,
                    maxSpreadPercent: config.maxSpreadPercent,
                    volumeDecayRelativeVolume: config.volumeDecayRelativeVolume,
                    openInterestDivergencePercent: config.openInterestDivergencePercent,
                    staleDataMaxAgeMs: config.staleDataMaxAgeMs,
                    maxHoldMinutes: config.maxHoldMinutes,
                    preferStreamData: config.preferStreamData,
                    streamDataMaxAgeMs: config.streamDataMaxAgeMs,
                    closeOnStop: config.closeOnStop,
                    closeOnTarget: config.closeOnTarget,
                    closeOnStaleData: config.closeOnStaleData,
                    closeOnMaxHold: config.closeOnMaxHold,
                    closeOnSpreadWidening: config.closeOnSpreadWidening,
                    closeOnVolumeDecay: config.closeOnVolumeDecay,
                    closeOnOpenInterestDivergence: config.closeOnOpenInterestDivergence,
                    maxEventsPerRun: config.maxEventsPerRun
                });
                runRecord.result = await (dependencies.monitorFn ?? monitorOpenFuturesPositions)(
                    monitorOptions,
                    {
                        client,
                        repository,
                        streamManager,
                        alertOptions: dependencies.alertOptions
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
        managedStreamState.manager?.stop();
    }

    return {
        mode: "paper",
        startedAt,
        finishedAt: new Date(now()).toISOString(),
        intervalMs: config.intervalMs,
        maxRuns,
        runs
    };
}

export function mergeScheduledMonitorOptions(
    options: Partial<FuturesScheduledMonitorOptions> = {}
): FuturesScheduledMonitorOptions {
    return {
        ...DEFAULT_SCHEDULED_MONITOR_OPTIONS,
        ...options,
        intervalMs: Math.max(1_000, Math.floor(options.intervalMs ?? DEFAULT_SCHEDULED_MONITOR_OPTIONS.intervalMs)),
        runImmediately: options.runImmediately ?? DEFAULT_SCHEDULED_MONITOR_OPTIONS.runImmediately,
        maxRuns: options.maxRuns === undefined ? undefined : Math.max(1, Math.floor(options.maxRuns)),
        signal: options.signal
    };
}

async function refreshManagedStreamManager(
    config: FuturesScheduledMonitorOptions,
    repository: FuturesMonitorRepository,
    client: BinanceFuturesClient,
    current: ManagedStreamState,
    providedStreamManager?: StreamSnapshotProvider,
    streamManagerFactory: (options: BinanceFuturesStreamManagerOptions) => ManagedFuturesStreamManager = (options) => new BinanceFuturesStreamManager(options)
): Promise<ManagedStreamState> {
    if (providedStreamManager || config.preferStreamData === false) return current;
    const symbols = await listOpenPaperSymbols(repository, config.symbol);
    if (sameSymbols(symbols, current.symbols)) return current;

    current.manager?.stop();
    if (symbols.length === 0) {
        return { symbols: [], manager: undefined };
    }

    try {
        const manager = streamManagerFactory({
            symbols,
            client,
            enableRestFallback: true,
            restFallbackIntervalMs: Math.max(1_000, Math.floor(config.intervalMs / 2)),
            pollRestFallbackOnStart: false
        });
        manager.start();
        await manager.pollFallbackOnce?.(symbols);
        return { symbols, manager };
    } catch {
        return { symbols: [], manager: undefined };
    }
}

async function listOpenPaperSymbols(
    repository: FuturesMonitorRepository,
    symbol?: string
): Promise<string[]> {
    const openPositions = await repository.listOpenPositions(symbol);
    return Array.from(new Set(openPositions.map((position) => position.symbol))).sort();
}

function sameSymbols(left: string[], right: string[]): boolean {
    if (left.length !== right.length) return false;
    return left.every((symbol, index) => symbol === right[index]);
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

function omitUndefined<T extends Record<string, unknown>>(value: T): Partial<T> {
    return Object.fromEntries(
        Object.entries(value).filter(([, entry]) => entry !== undefined)
    ) as Partial<T>;
}
