import {
    FuturesPositionDecision,
    FuturesPositionMarketSnapshot,
    FuturesPositionMonitorConfig
} from "../../types/futuresMonitoring.js";
import { FuturesPaperPositionRecord, FuturesPositionEventRecord } from "../../types/futuresPersistence.js";

export const DEFAULT_FUTURES_POSITION_MONITOR_CONFIG: FuturesPositionMonitorConfig = {
    fundingWarningAbsRate: 0.0005,
    liquidationBufferWarningPercent: 8,
    maxSpreadPercent: 0.12,
    volumeDecayRelativeVolume: 0.35,
    openInterestDivergencePercent: 20,
    staleDataMaxAgeMs: 10 * 60 * 1000,
    maxHoldMinutes: 240,
    preferStreamData: true,
    streamDataMaxAgeMs: 15_000,
    closeOnStop: true,
    closeOnTarget: true,
    closeOnStaleData: false,
    closeOnMaxHold: true,
    closeOnSpreadWidening: false,
    closeOnVolumeDecay: false,
    closeOnOpenInterestDivergence: false,
    maxEventsPerRun: 250
};

export function mergeMonitorConfig(
    overrides: Partial<FuturesPositionMonitorConfig> = {}
): FuturesPositionMonitorConfig {
    const definedOverrides = omitUndefined(overrides);
    return {
        ...DEFAULT_FUTURES_POSITION_MONITOR_CONFIG,
        ...definedOverrides,
        streamDataMaxAgeMs: Math.max(1_000, Math.floor(definedOverrides.streamDataMaxAgeMs ?? DEFAULT_FUTURES_POSITION_MONITOR_CONFIG.streamDataMaxAgeMs)),
        maxEventsPerRun: Math.max(1, Math.floor(definedOverrides.maxEventsPerRun ?? DEFAULT_FUTURES_POSITION_MONITOR_CONFIG.maxEventsPerRun))
    };
}

export function evaluateFuturesPosition(
    position: FuturesPaperPositionRecord,
    market: FuturesPositionMarketSnapshot,
    events: FuturesPositionEventRecord[],
    config: FuturesPositionMonitorConfig
): FuturesPositionDecision {
    const pnlPercent = calculatePnlPercent(position, market.markPrice);
    const leveragedPnlPercent = pnlPercent * position.leverage;
    const liquidationBufferPercent = calculateLiquidationBufferPercent(position, market.markPrice);
    const basePayload = {
        symbol: position.symbol,
        side: position.side,
        entryPrice: position.entryPrice,
        invalidationPrice: position.invalidationPrice,
        estimatedLiquidationPrice: position.estimatedLiquidationPrice,
        target1: position.target1,
        target2: position.target2,
        target3: position.target3,
        fundingRate: market.fundingRate,
        nextFundingTime: market.nextFundingTime,
        marketDataSource: market.marketDataSource,
        restFallbackReason: market.restFallbackReason,
        streamSnapshotAgeMs: market.streamSnapshotAgeMs,
        spreadPercent: market.spreadPercent,
        sourceTime: market.sourceTime,
        marketDataAgeMs: market.marketDataAgeMs,
        openInterest: market.openInterest,
        entryOpenInterest: market.entryOpenInterest,
        openInterestChangePercent: market.openInterestChangePercent,
        relativeVolume: market.relativeVolume,
        latestKlineVolume: market.latestKlineVolume,
        averageKlineVolume: market.averageKlineVolume,
        latestKlineAgeMs: market.latestKlineAgeMs,
        pnlPercent,
        leveragedPnlPercent,
        liquidationBufferPercent,
        capturedAt: market.capturedAt
    };

    if (market.marketDataAgeMs > config.staleDataMaxAgeMs || (market.latestKlineAgeMs ?? 0) > config.staleDataMaxAgeMs) {
        return {
            eventType: "STALE_DATA",
            shouldClose: config.closeOnStaleData,
            reason: `market data is stale; age ${market.marketDataAgeMs}ms`,
            price: market.lastPrice,
            markPrice: market.markPrice,
            pnlPercent,
            leveragedPnlPercent,
            liquidationBufferPercent,
            payload: basePayload
        };
    }

    if (isStopHit(position, market.markPrice)) {
        return {
            eventType: "STOP_HIT",
            shouldClose: config.closeOnStop,
            reason: `${position.side} invalidation reached`,
            price: market.lastPrice,
            markPrice: market.markPrice,
            pnlPercent,
            leveragedPnlPercent,
            liquidationBufferPercent,
            payload: basePayload
        };
    }

    const holdMinutes = calculateHoldMinutes(position.openedAt, market.capturedAt);
    if (holdMinutes >= config.maxHoldMinutes) {
        return {
            eventType: "TIME_EXIT",
            shouldClose: config.closeOnMaxHold,
            reason: `max hold time reached: ${holdMinutes.toFixed(2)} minutes`,
            price: market.lastPrice,
            markPrice: market.markPrice,
            pnlPercent,
            leveragedPnlPercent,
            liquidationBufferPercent,
            payload: {
                ...basePayload,
                holdMinutes,
                maxHoldMinutes: config.maxHoldMinutes
            }
        };
    }

    if (liquidationBufferPercent <= config.liquidationBufferWarningPercent) {
        return {
            eventType: "LIQUIDATION_BUFFER_DANGEROUS",
            shouldClose: false,
            reason: `liquidation buffer is ${liquidationBufferPercent.toFixed(2)}%`,
            price: market.lastPrice,
            markPrice: market.markPrice,
            pnlPercent,
            leveragedPnlPercent,
            liquidationBufferPercent,
            payload: basePayload
        };
    }

    const target = getHitTarget(position, market.markPrice);
    if (target && !hasTargetEvent(events, target.level)) {
        return {
            eventType: "TARGET_HIT",
            shouldClose: config.closeOnTarget,
            reason: `${position.side} target ${target.level} reached`,
            price: market.lastPrice,
            markPrice: market.markPrice,
            pnlPercent,
            leveragedPnlPercent,
            liquidationBufferPercent,
            payload: {
                ...basePayload,
                targetLevel: target.level,
                targetPrice: target.price
            }
        };
    }

    if (market.spreadPercent > config.maxSpreadPercent && !hasRecentEvent(events, "SPREAD_WIDENED")) {
        return {
            eventType: "SPREAD_WIDENED",
            shouldClose: config.closeOnSpreadWidening,
            reason: `spread widened to ${market.spreadPercent.toFixed(4)}%`,
            price: market.lastPrice,
            markPrice: market.markPrice,
            pnlPercent,
            leveragedPnlPercent,
            liquidationBufferPercent,
            payload: {
                ...basePayload,
                maxSpreadPercent: config.maxSpreadPercent
            }
        };
    }

    if ((market.relativeVolume ?? 1) <= config.volumeDecayRelativeVolume && !hasRecentEvent(events, "VOLUME_DECAY")) {
        return {
            eventType: "VOLUME_DECAY",
            shouldClose: config.closeOnVolumeDecay,
            reason: `relative volume decayed to ${(market.relativeVolume ?? 0).toFixed(4)}x`,
            price: market.lastPrice,
            markPrice: market.markPrice,
            pnlPercent,
            leveragedPnlPercent,
            liquidationBufferPercent,
            payload: {
                ...basePayload,
                volumeDecayRelativeVolume: config.volumeDecayRelativeVolume
            }
        };
    }

    if (isOpenInterestDivergence(position, market, pnlPercent, config.openInterestDivergencePercent) && !hasRecentEvent(events, "OPEN_INTEREST_DIVERGENCE")) {
        return {
            eventType: "OPEN_INTEREST_DIVERGENCE",
            shouldClose: config.closeOnOpenInterestDivergence,
            reason: `open interest diverged by ${(market.openInterestChangePercent ?? 0).toFixed(2)}%`,
            price: market.lastPrice,
            markPrice: market.markPrice,
            pnlPercent,
            leveragedPnlPercent,
            liquidationBufferPercent,
            payload: {
                ...basePayload,
                openInterestDivergencePercent: config.openInterestDivergencePercent
            }
        };
    }

    if (isFundingWarning(position, market.fundingRate, config.fundingWarningAbsRate) && !hasRecentEvent(events, "FUNDING_WARNING")) {
        return {
            eventType: "FUNDING_WARNING",
            shouldClose: false,
            reason: `funding is hostile at ${(market.fundingRate * 100).toFixed(4)}%`,
            price: market.lastPrice,
            markPrice: market.markPrice,
            pnlPercent,
            leveragedPnlPercent,
            liquidationBufferPercent,
            payload: basePayload
        };
    }

    return {
        eventType: "HELD",
        shouldClose: false,
        reason: "no exit rule triggered",
        price: market.lastPrice,
        markPrice: market.markPrice,
        pnlPercent,
        leveragedPnlPercent,
        liquidationBufferPercent,
        payload: basePayload
    };
}

export function calculatePnlPercent(position: FuturesPaperPositionRecord, markPrice: number): number {
    if (position.entryPrice <= 0) return 0;
    const raw = position.side === "LONG"
        ? ((markPrice - position.entryPrice) / position.entryPrice) * 100
        : ((position.entryPrice - markPrice) / position.entryPrice) * 100;
    return round(raw, 4);
}

export function calculateLiquidationBufferPercent(position: FuturesPaperPositionRecord, markPrice: number): number {
    if (markPrice <= 0) return 0;
    const raw = position.side === "LONG"
        ? ((markPrice - position.estimatedLiquidationPrice) / markPrice) * 100
        : ((position.estimatedLiquidationPrice - markPrice) / markPrice) * 100;
    return round(raw, 4);
}

function isStopHit(position: FuturesPaperPositionRecord, markPrice: number): boolean {
    return position.side === "LONG"
        ? markPrice <= position.invalidationPrice
        : markPrice >= position.invalidationPrice;
}

function getHitTarget(position: FuturesPaperPositionRecord, markPrice: number): { level: number; price: number } | undefined {
    const targets = [
        { level: 3, price: position.target3 },
        { level: 2, price: position.target2 },
        { level: 1, price: position.target1 }
    ];

    return targets.find((target) => position.side === "LONG"
        ? markPrice >= target.price
        : markPrice <= target.price);
}

function isFundingWarning(position: FuturesPaperPositionRecord, fundingRate: number, threshold: number): boolean {
    if (Math.abs(fundingRate) < threshold) return false;
    return position.side === "LONG"
        ? fundingRate > 0
        : fundingRate < 0;
}

function hasTargetEvent(events: FuturesPositionEventRecord[], targetLevel: number): boolean {
    return events.some((event) => event.eventType === "TARGET_HIT" && event.payload.targetLevel === targetLevel);
}

function hasRecentEvent(events: FuturesPositionEventRecord[], eventType: FuturesPositionEventRecord["eventType"]): boolean {
    return events.slice(-5).some((event) => event.eventType === eventType);
}

function isOpenInterestDivergence(
    position: FuturesPaperPositionRecord,
    market: FuturesPositionMarketSnapshot,
    pnlPercent: number,
    thresholdPercent: number
): boolean {
    const change = market.openInterestChangePercent;
    if (change === undefined) return false;
    if (change <= -thresholdPercent) return true;
    if (pnlPercent < 0 && change >= thresholdPercent) return true;
    return position.side === "LONG" && market.markPrice < position.entryPrice && change >= thresholdPercent;
}

function calculateHoldMinutes(openedAt: string, capturedAt: string): number {
    const start = Date.parse(openedAt);
    const end = Date.parse(capturedAt);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return 0;
    return (end - start) / 60000;
}

function round(value: number, decimals: number): number {
    const factor = 10 ** decimals;
    return Math.round(value * factor) / factor;
}

function omitUndefined<T extends Record<string, unknown>>(value: T): Partial<T> {
    return Object.fromEntries(
        Object.entries(value).filter(([, entry]) => entry !== undefined)
    ) as Partial<T>;
}
