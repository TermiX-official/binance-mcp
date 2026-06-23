import { parseRequiredNumber } from "../binance-futures/normalizer.js";
import { FuturesMonitorRepository } from "../../storage/futuresRepositories.js";
import {
    FuturesExecutionAuditRecord,
    FuturesOpenOrderCleanupEntry,
    FuturesOpenOrderCleanupResult,
    FuturesOpenOrderRecord
} from "../../types/futuresExecution.js";
import { BinanceFuturesExecutionClient } from "./client.js";
import { resolveFuturesExecutionPolicy } from "./executor.js";

type FetchLike = (input: string | URL, init?: RequestInit) => Promise<Response>;

type OrderMaintenanceDependencies = {
    repository?: FuturesMonitorRepository;
    executionClient?: BinanceFuturesExecutionClient;
    fetchFn?: FetchLike;
    env?: NodeJS.ProcessEnv;
};

type OrderMaintenanceOptions = {
    symbol?: string;
    maxOrderAgeMs?: number;
    cancelOrphanedProtectionOrders?: boolean;
};

export async function cleanupStaleFuturesOpenOrders(
    options: OrderMaintenanceOptions = {},
    dependencies: OrderMaintenanceDependencies = {}
): Promise<FuturesOpenOrderCleanupResult> {
    const env = dependencies.env ?? process.env;
    const repository = dependencies.repository ?? new FuturesMonitorRepository();
    const policy = resolveFuturesExecutionPolicy(env);
    const scopeSymbol = options.symbol?.trim().toUpperCase();
    const maxOrderAgeMs = resolveMaxOrderAgeMs(options.maxOrderAgeMs, env);
    const cancelOrphanedProtectionOrders = options.cancelOrphanedProtectionOrders !== false;

    if (!policy.allowed) {
        await recordBlockedOrderMaintenance(repository, {
            action: "ORDER_RECONCILIATION",
            outcome: "BLOCKED",
            mode: policy.mode,
            symbol: scopeSymbol,
            message: policy.reason ?? "futures order maintenance is disabled",
            request: summarizeOrderMaintenanceRequest(options),
            error: policy.reason
        });
        throw new Error(policy.reason ?? "futures order maintenance is disabled");
    }

    if (!policy.hasCredentials) {
        await recordBlockedOrderMaintenance(repository, {
            action: "ORDER_RECONCILIATION",
            outcome: "BLOCKED",
            mode: policy.mode,
            symbol: scopeSymbol,
            message: "Binance API key and secret are required for futures order maintenance",
            request: summarizeOrderMaintenanceRequest(options),
            error: "Binance API key and secret are required for futures order maintenance"
        });
        throw new Error("Binance API key and secret are required for futures order maintenance");
    }

    const executionClient = dependencies.executionClient ?? new BinanceFuturesExecutionClient({
        baseUrl: policy.baseUrl,
        apiKey: env.BINANCE_API_KEY,
        apiSecret: env.BINANCE_API_SECRET,
        fetchFn: dependencies.fetchFn
    });

    let checkedAt = new Date().toISOString();
    try {
        await recordOrderMaintenanceAudit(repository, {
            action: "ORDER_RECONCILIATION",
            outcome: "STARTED",
            mode: policy.mode,
            symbol: scopeSymbol,
            message: scopeSymbol
                ? `Starting futures open-order reconciliation for ${scopeSymbol}`
                : "Starting futures open-order reconciliation",
            request: summarizeOrderMaintenanceRequest(options)
        });

        const [openOrders, positionRisk] = await Promise.all([
            executionClient.openOrders(scopeSymbol),
            executionClient.positionRisk(scopeSymbol)
        ]);
        checkedAt = new Date().toISOString();

        const livePositions = new Set(
            positionRisk
                .filter((position) => parseRequiredNumber(position.positionAmt) !== 0)
                .map((position) => position.symbol.toUpperCase())
        );

        const orders = [...openOrders].sort((left, right) => {
            const leftTime = left.updateTime ?? left.time ?? 0;
            const rightTime = right.updateTime ?? right.time ?? 0;
            return leftTime - rightTime;
        });

        const entries: FuturesOpenOrderCleanupEntry[] = [];
        const warnings: string[] = [];
        let staleOrders = 0;
        let orphanedOrders = 0;
        let canceledOrders = 0;
        let skippedOrders = 0;
        let failedOrders = 0;

        for (const order of orders) {
            const ageMs = calculateOrderAgeMs(order, checkedAt);
            const stale = ageMs > maxOrderAgeMs;
            const orphaned = cancelOrphanedProtectionOrders && isOrphanedProtectionOrder(order, livePositions);
            const shouldCancel = stale || orphaned;

            if (!shouldCancel) {
                skippedOrders += 1;
                entries.push({
                    order,
                    reason: `kept; age ${ageMs}ms is within the ${maxOrderAgeMs}ms window`,
                    stale: false,
                    orphaned: false,
                    canceled: false
                });
                continue;
            }

            if (stale) staleOrders += 1;
            if (orphaned) orphanedOrders += 1;

            try {
                const cancelResponse = await executionClient.cancelOrder(order.symbol, order.orderId);
                canceledOrders += 1;
                entries.push({
                    order,
                    reason: stale
                        ? `canceled stale order older than ${maxOrderAgeMs}ms`
                        : "canceled orphaned protection order after the live position was closed",
                    stale,
                    orphaned,
                    canceled: true,
                    cancelResponse
                });
            } catch (error) {
                failedOrders += 1;
                const errorMessage = error instanceof Error ? error.message : String(error);
                warnings.push(`failed to cancel ${order.symbol}#${order.orderId}: ${errorMessage}`);
                entries.push({
                    order,
                    reason: stale
                        ? `stale order older than ${maxOrderAgeMs}ms`
                        : "orphaned protection order after the live position was closed",
                    stale,
                    orphaned,
                    canceled: false,
                    error: errorMessage
                });
            }
        }

        const result: FuturesOpenOrderCleanupResult = {
            status: "reconciled",
            mode: policy.mode as "testnet" | "live",
            checkedAt,
            symbol: scopeSymbol,
            maxOrderAgeMs,
            totalOpenOrders: orders.length,
            staleOrders,
            orphanedOrders,
            canceledOrders,
            skippedOrders,
            failedOrders,
            warnings,
            policy,
            orders: entries
        };

        await recordOrderMaintenanceAudit(repository, {
            action: "ORDER_RECONCILIATION",
            outcome: failedOrders > 0 ? "FAILED" : "SUCCEEDED",
            mode: policy.mode,
            symbol: scopeSymbol,
            message: scopeSymbol
                ? `Reconciled ${orders.length} open orders for ${scopeSymbol}`
                : `Reconciled ${orders.length} open orders`,
            request: summarizeOrderMaintenanceRequest(options),
            result: summarizeOrderMaintenanceResult(result)
        });

        return result;
    } catch (error) {
        await recordOrderMaintenanceAudit(repository, {
            action: "ORDER_RECONCILIATION",
            outcome: "FAILED",
            mode: policy.mode,
            symbol: scopeSymbol,
            message: scopeSymbol
                ? `Futures open-order reconciliation failed for ${scopeSymbol}`
                : "Futures open-order reconciliation failed",
            request: summarizeOrderMaintenanceRequest(options),
            error: errorMessage(error)
        });
        throw error;
    }
}

async function recordBlockedOrderMaintenance(
    repository: FuturesMonitorRepository,
    input: Omit<FuturesExecutionAuditRecord, "id" | "createdAt">
): Promise<never> {
    await recordOrderMaintenanceAudit(repository, input);
    throw new Error(input.message);
}

async function recordOrderMaintenanceAudit(
    repository: FuturesMonitorRepository,
    input: Omit<FuturesExecutionAuditRecord, "id" | "createdAt">
): Promise<void> {
    try {
        await repository.recordExecutionAudit(input);
    } catch {
        // Audit logging must never block reconciliation.
    }
}

function resolveMaxOrderAgeMs(value: number | undefined, env: NodeJS.ProcessEnv): number {
    if (value !== undefined) return value;
    const parsed = parsePositiveNumber(env.BINANCE_FUTURES_STALE_OPEN_ORDER_MAX_AGE_MS);
    return parsed ?? 24 * 60 * 60 * 1000;
}

function calculateOrderAgeMs(order: FuturesOpenOrderRecord, nowIso: string): number {
    const orderTime = order.updateTime ?? order.time ?? Date.now();
    return Math.max(0, new Date(nowIso).getTime() - orderTime);
}

function isOrphanedProtectionOrder(order: FuturesOpenOrderRecord, livePositions: Set<string>): boolean {
    if (!isProtectionOrder(order)) return false;
    return !livePositions.has(order.symbol.toUpperCase());
}

function isProtectionOrder(order: FuturesOpenOrderRecord): boolean {
    return Boolean(order.reduceOnly || order.closePosition || isProtectionType(order.type));
}

function isProtectionType(type: string | undefined): boolean {
    return type === "STOP_MARKET"
        || type === "TAKE_PROFIT_MARKET"
        || type === "STOP"
        || type === "TAKE_PROFIT";
}

function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

function parsePositiveNumber(value: string | undefined): number | undefined {
    if (value === undefined) return undefined;
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function summarizeOrderMaintenanceRequest(options: OrderMaintenanceOptions): Record<string, unknown> {
    return {
        symbol: options.symbol?.trim().toUpperCase(),
        maxOrderAgeMs: options.maxOrderAgeMs,
        cancelOrphanedProtectionOrders: options.cancelOrphanedProtectionOrders
    };
}

function summarizeOrderMaintenanceResult(result: FuturesOpenOrderCleanupResult): Record<string, unknown> {
    return {
        status: result.status,
        mode: result.mode,
        symbol: result.symbol,
        maxOrderAgeMs: result.maxOrderAgeMs,
        totalOpenOrders: result.totalOpenOrders,
        staleOrders: result.staleOrders,
        orphanedOrders: result.orphanedOrders,
        canceledOrders: result.canceledOrders,
        skippedOrders: result.skippedOrders,
        failedOrders: result.failedOrders,
        orderIds: result.orders.map((entry) => entry.order.orderId),
        warningCount: result.warnings.length
    };
}
