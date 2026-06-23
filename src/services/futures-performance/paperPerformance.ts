import { FuturesMonitorRepository } from "../../storage/futuresRepositories.js";
import {
    FuturesPaperPerformanceOptions,
    FuturesPaperPerformanceReport,
    FuturesPerformanceBucket
} from "../../types/futuresPerformance.js";
import {
    FuturesEntrySignalRecord,
    FuturesPaperPositionRecord,
    FuturesPositionEventRecord
} from "../../types/futuresPersistence.js";

type PaperPerformanceDependencies = {
    repository?: FuturesMonitorRepository;
};

type ClosedPositionMetric = {
    position: FuturesPaperPositionRecord;
    signal?: FuturesEntrySignalRecord;
    closeEvent: FuturesPositionEventRecord;
    pnlPercent: number;
    leveragedPnlPercent: number;
    holdMinutes: number;
    setupType: string;
    signalScore: number;
    riskLabel: string;
    signalReasons: string[];
    signalWarnings: string[];
    signalRejectionReasons: string[];
    exitEventType: FuturesPositionEventRecord["eventType"];
    exitReason: string;
    closedAt: string;
    fundingRate: number;
    estimatedFundingImpactPercent: number;
    estimatedFundingCostPercent: number;
};

export async function getFuturesPaperPerformance(
    options: FuturesPaperPerformanceOptions = {},
    dependencies: PaperPerformanceDependencies = {}
): Promise<FuturesPaperPerformanceReport> {
    const repository = dependencies.repository ?? new FuturesMonitorRepository();
    const [signalsRaw, positionsRaw, eventsRaw, alertDeliveriesRaw] = await Promise.all([
        repository.listSignals(options.symbol),
        repository.listPositions(options.symbol),
        repository.listPositionEvents(options.symbol),
        repository.listAlertDeliveries(options.symbol)
    ]);
    const dateFilter = buildDateFilter(options);
    const signals = signalsRaw.filter((signal) => dateFilter(signal.createdAt));
    const positions = positionsRaw.filter((position) => dateFilter(position.openedAt));
    const positionIds = new Set(positions.map((position) => position.id));
    const events = eventsRaw.filter((event) => positionIds.has(event.positionId));
    const alertDeliveries = alertDeliveriesRaw.filter((delivery) => dateFilter(delivery.createdAt));
    const signalsById = new Map(signalsRaw.map((signal) => [signal.id, signal]));
    const eventsByPositionId = groupBy(events, (event) => event.positionId);
    const closedMetrics = positions
        .filter((position) => position.status === "CLOSED")
        .flatMap((position) => {
            const positionEvents = eventsByPositionId.get(position.id) ?? [];
            const closeEvent = [...positionEvents].reverse().find((event) => event.eventType === "CLOSED");
            if (!closeEvent) return [];
            return [buildClosedMetric(position, signalsById.get(position.signalId), closeEvent)];
        });
    const tradeReviews = closedMetrics
        .map(buildTradeReview)
        .sort((a, b) =>
            Date.parse(b.closedAt) - Date.parse(a.closedAt)
            || b.pnlPercent - a.pnlPercent
            || a.positionId.localeCompare(b.positionId)
        );

    const wins = closedMetrics.filter((metric) => metric.pnlPercent > 0).length;
    const losses = closedMetrics.filter((metric) => metric.pnlPercent < 0).length;
    const breakeven = closedMetrics.filter((metric) => metric.pnlPercent === 0).length;
    const openPositions = positions.filter((position) => position.status === "OPEN").length;
    const closedPositions = positions.filter((position) => position.status === "CLOSED").length;

    return {
        generatedAt: new Date().toISOString(),
        mode: "paper",
        filters: options,
        totals: {
            signals: signals.length,
            positions: positions.length,
            openPositions,
            closedPositions,
            wins,
            losses,
            breakeven,
            winRatePercent: percent(wins, closedMetrics.length),
            averagePnlPercent: average(closedMetrics.map((metric) => metric.pnlPercent)),
            averageLeveragedPnlPercent: average(closedMetrics.map((metric) => metric.leveragedPnlPercent)),
            totalPnlPercent: sum(closedMetrics.map((metric) => metric.pnlPercent)),
            totalLeveragedPnlPercent: sum(closedMetrics.map((metric) => metric.leveragedPnlPercent)),
            bestPnlPercent: maxOrZero(closedMetrics.map((metric) => metric.pnlPercent)),
            worstPnlPercent: minOrZero(closedMetrics.map((metric) => metric.pnlPercent)),
            maxDrawdownPercent: calculateMaxDrawdown(closedMetrics.map((metric) => metric.pnlPercent)),
            averageHoldMinutes: average(closedMetrics.map((metric) => metric.holdMinutes))
        },
        bySide: buildBuckets(closedMetrics, (metric) => metric.position.side),
        bySetupType: buildBuckets(closedMetrics, (metric) => metric.setupType),
        exitReasons: [...countBy(
            closedMetrics.map((metric) => getClosedBy(metric.closeEvent))
        ).entries()]
            .map(([eventType, count]) => ({ eventType, count }))
            .sort((a, b) => b.count - a.count),
        alertDeliveries: {
            total: alertDeliveries.length,
            sent: alertDeliveries.filter((delivery) => delivery.status === "SENT").length,
            failed: alertDeliveries.filter((delivery) => delivery.status === "FAILED").length,
            skipped: alertDeliveries.filter((delivery) => delivery.status === "SKIPPED").length
        },
        funding: {
            estimatedImpactPercent: sum(tradeReviews.map((review) => review.estimatedFundingImpactPercent)),
            estimatedCostPercent: sum(tradeReviews.map((review) => review.estimatedFundingCostPercent))
        },
        tradeReviews,
        falsePositiveReviews: tradeReviews.filter((review) => review.pnlPercent <= 0)
    };
}

function buildClosedMetric(
    position: FuturesPaperPositionRecord,
    signal: FuturesEntrySignalRecord | undefined,
    closeEvent: FuturesPositionEventRecord
): ClosedPositionMetric {
    const pnlPercent = numericPayload(closeEvent.payload.pnlPercent)
        ?? calculateFallbackPnl(position, closeEvent.markPrice);
    const leveragedPnlPercent = numericPayload(closeEvent.payload.leveragedPnlPercent)
        ?? pnlPercent * position.leverage;
    const holdMinutes = calculateHoldMinutes(position.openedAt, position.closedAt ?? closeEvent.createdAt);
    const fundingRate = numericPayload(closeEvent.payload.fundingRate) ?? 0;
    const estimatedFundingImpactPercent = calculateFundingImpactPercent(position.side, fundingRate, holdMinutes);

    return {
        position,
        signal,
        closeEvent,
        pnlPercent: round(pnlPercent, 4),
        leveragedPnlPercent: round(leveragedPnlPercent, 4),
        holdMinutes,
        setupType: signal?.setupType ?? "unknown",
        signalScore: signal?.score ?? 0,
        riskLabel: signal?.riskLabel ?? "unknown",
        signalReasons: signal?.reasons ?? [],
        signalWarnings: signal?.warnings ?? [],
        signalRejectionReasons: signal?.rejectionReasons ?? [],
        exitEventType: getClosedBy(closeEvent),
        exitReason: getCloseReason(closeEvent),
        closedAt: position.closedAt ?? closeEvent.createdAt,
        fundingRate: round(fundingRate, 6),
        estimatedFundingImpactPercent,
        estimatedFundingCostPercent: round(Math.max(0, -estimatedFundingImpactPercent), 4)
    };
}

function buildTradeReview(metric: ClosedPositionMetric) {
    return {
        positionId: metric.position.id,
        signalId: metric.position.signalId,
        analysisId: metric.position.analysisId,
        symbol: metric.position.symbol,
        side: metric.position.side,
        setupType: metric.setupType,
        signalScore: metric.signalScore,
        riskLabel: metric.riskLabel,
        signalReasons: [...metric.signalReasons],
        signalWarnings: [...metric.signalWarnings],
        signalRejectionReasons: [...metric.signalRejectionReasons],
        openedAt: metric.position.openedAt,
        closedAt: metric.closedAt,
        holdMinutes: metric.holdMinutes,
        entryPrice: metric.position.entryPrice,
        exitPrice: metric.closeEvent.price,
        markPrice: metric.closeEvent.markPrice,
        exitEventType: metric.exitEventType,
        exitReason: metric.exitReason,
        pnlPercent: metric.pnlPercent,
        leveragedPnlPercent: metric.leveragedPnlPercent,
        fundingRate: metric.fundingRate,
        estimatedFundingImpactPercent: metric.estimatedFundingImpactPercent,
        estimatedFundingCostPercent: metric.estimatedFundingCostPercent
    };
}

function buildBuckets(
    metrics: ClosedPositionMetric[],
    keyFn: (metric: ClosedPositionMetric) => string
): FuturesPerformanceBucket[] {
    const grouped = groupBy(metrics, keyFn);
    return [...grouped.entries()]
        .map(([key, values]) => {
            const wins = values.filter((metric) => metric.pnlPercent > 0).length;
            const losses = values.filter((metric) => metric.pnlPercent < 0).length;
            const pnlValues = values.map((metric) => metric.pnlPercent);

            return {
                key,
                trades: values.length,
                closedTrades: values.length,
                wins,
                losses,
                winRatePercent: percent(wins, values.length),
                averagePnlPercent: average(pnlValues),
                totalPnlPercent: sum(pnlValues),
                bestPnlPercent: maxOrZero(pnlValues),
                worstPnlPercent: minOrZero(pnlValues)
            };
        })
        .sort((a, b) => b.trades - a.trades || b.totalPnlPercent - a.totalPnlPercent);
}

function calculateFallbackPnl(position: FuturesPaperPositionRecord, closeMarkPrice: number): number {
    if (position.entryPrice <= 0) return 0;
    return position.side === "LONG"
        ? ((closeMarkPrice - position.entryPrice) / position.entryPrice) * 100
        : ((position.entryPrice - closeMarkPrice) / position.entryPrice) * 100;
}

function calculateHoldMinutes(start: string, end: string): number {
    const startMs = Date.parse(start);
    const endMs = Date.parse(end);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) return 0;
    return round((endMs - startMs) / 60000, 4);
}

function getClosedBy(event: FuturesPositionEventRecord) {
    const closedBy = event.payload.closedBy;
    return typeof closedBy === "string" ? closedBy as FuturesPositionEventRecord["eventType"] : "CLOSED";
}

function getCloseReason(event: FuturesPositionEventRecord): string {
    const reason = event.payload.reason;
    if (typeof reason === "string" && reason.trim().length > 0) {
        return reason;
    }
    return getClosedBy(event);
}

function calculateFundingImpactPercent(
    side: "LONG" | "SHORT",
    fundingRate: number,
    holdMinutes: number
): number {
    if (!Number.isFinite(fundingRate) || fundingRate === 0 || holdMinutes <= 0) return 0;
    const intervals = holdMinutes / 480;
    const raw = (side === "LONG" ? -fundingRate : fundingRate) * intervals * 100;
    return round(raw, 4);
}

function buildDateFilter(options: FuturesPaperPerformanceOptions): (isoDate: string) => boolean {
    const start = options.startTime ? Date.parse(options.startTime) : undefined;
    const end = options.endTime ? Date.parse(options.endTime) : undefined;

    return (isoDate: string) => {
        const value = Date.parse(isoDate);
        if (!Number.isFinite(value)) return false;
        if (start !== undefined && value < start) return false;
        if (end !== undefined && value > end) return false;
        return true;
    };
}

function calculateMaxDrawdown(values: number[]): number {
    let equity = 0;
    let peak = 0;
    let maxDrawdown = 0;

    for (const value of values) {
        equity += value;
        peak = Math.max(peak, equity);
        maxDrawdown = Math.min(maxDrawdown, equity - peak);
    }

    return round(maxDrawdown, 4);
}

function numericPayload(value: unknown): number | undefined {
    return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function groupBy<T>(values: T[], keyFn: (value: T) => string): Map<string, T[]> {
    const grouped = new Map<string, T[]>();
    for (const value of values) {
        const key = keyFn(value);
        grouped.set(key, [...(grouped.get(key) ?? []), value]);
    }
    return grouped;
}

function countBy<T extends string>(values: T[]): Map<T, number> {
    const counts = new Map<T, number>();
    for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
    return counts;
}

function percent(value: number, total: number): number {
    if (total === 0) return 0;
    return round((value / total) * 100, 4);
}

function average(values: number[]): number {
    if (values.length === 0) return 0;
    return round(sum(values) / values.length, 4);
}

function sum(values: number[]): number {
    return round(values.reduce((total, value) => total + value, 0), 4);
}

function maxOrZero(values: number[]): number {
    return values.length === 0 ? 0 : round(Math.max(...values), 4);
}

function minOrZero(values: number[]): number {
    return values.length === 0 ? 0 : round(Math.min(...values), 4);
}

function round(value: number, decimals = 4): number {
    const factor = 10 ** decimals;
    return Math.round(value * factor) / factor;
}
