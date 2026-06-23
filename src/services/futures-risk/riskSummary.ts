import {
    calculateLiquidationBufferPercent,
    calculatePnlPercent
} from "../futures-monitoring/exitRules.js";
import { FuturesMonitorRepository } from "../../storage/futuresRepositories.js";
import {
    FuturesOpenPositionRisk,
    FuturesRiskSummary,
    FuturesRiskSummaryOptions
} from "../../types/futuresRisk.js";
import { FuturesPaperPositionRecord, FuturesPositionEventRecord } from "../../types/futuresPersistence.js";

type RiskSummaryDependencies = {
    repository?: FuturesMonitorRepository;
};

export async function getFuturesRiskSummary(
    options: Partial<FuturesRiskSummaryOptions> = {},
    dependencies: RiskSummaryDependencies = {}
): Promise<FuturesRiskSummary> {
    const config: FuturesRiskSummaryOptions = {
        symbol: options.symbol?.trim().toUpperCase(),
        liquidationBufferDangerPercent: options.liquidationBufferDangerPercent ?? 8
    };
    const repository = dependencies.repository ?? new FuturesMonitorRepository();
    const positions = await repository.listOpenPositions(config.symbol);
    const risks = await Promise.all(positions.map(async (position) => {
        const events = await repository.getPositionEvents(position.id);
        return buildPositionRisk(position, events);
    }));

    const openLongs = risks.filter((risk) => risk.side === "LONG").length;
    const openShorts = risks.filter((risk) => risk.side === "SHORT").length;
    const entryExposure = sum(risks.map((risk) => risk.entryExposure));
    const leveragedExposure = sum(risks.map((risk) => risk.leveragedExposure));

    return {
        generatedAt: new Date().toISOString(),
        mode: "paper",
        filters: {
            symbol: config.symbol,
            liquidationBufferDangerPercent: config.liquidationBufferDangerPercent
        },
        totals: {
            openPositions: risks.length,
            openLongs,
            openShorts,
            entryExposure,
            leveragedExposure,
            averageLeverage: average(risks.map((risk) => risk.leverage)),
            estimatedOpenPnlPercent: sum(risks.map((risk) => risk.pnlPercent)),
            estimatedOpenLeveragedPnlPercent: sum(risks.map((risk) => risk.leveragedPnlPercent)),
            dangerousLiquidationBufferCount: risks.filter((risk) => risk.liquidationBufferPercent <= config.liquidationBufferDangerPercent).length
        },
        closestToStop: [...risks].sort((a, b) => a.stopDistancePercent - b.stopDistancePercent).slice(0, 5),
        closestToLiquidation: [...risks].sort((a, b) => a.liquidationBufferPercent - b.liquidationBufferPercent).slice(0, 5),
        positions: risks
    };
}

function buildPositionRisk(
    position: FuturesPaperPositionRecord,
    events: FuturesPositionEventRecord[]
): FuturesOpenPositionRisk {
    const latestEvent = events[events.length - 1];
    const currentMarkPrice = latestEvent?.markPrice ?? position.entryPrice;
    const pnlPercent = numericPayload(latestEvent?.payload.pnlPercent)
        ?? calculatePnlPercent(position, currentMarkPrice);
    const leveragedPnlPercent = numericPayload(latestEvent?.payload.leveragedPnlPercent)
        ?? pnlPercent * position.leverage;

    return {
        positionId: position.id,
        symbol: position.symbol,
        side: position.side,
        status: "OPEN",
        entryPrice: position.entryPrice,
        currentMarkPrice,
        leverage: position.leverage,
        entryExposure: round(position.entryPrice, 4),
        leveragedExposure: round(position.entryPrice * position.leverage, 4),
        pnlPercent: round(pnlPercent, 4),
        leveragedPnlPercent: round(leveragedPnlPercent, 4),
        stopDistancePercent: calculateStopDistancePercent(position, currentMarkPrice),
        liquidationBufferPercent: calculateLiquidationBufferPercent(position, currentMarkPrice),
        lastEventType: latestEvent?.eventType,
        lastEventAt: latestEvent?.createdAt
    };
}

function calculateStopDistancePercent(position: FuturesPaperPositionRecord, markPrice: number): number {
    if (markPrice <= 0) return 0;
    const distance = position.side === "LONG"
        ? markPrice - position.invalidationPrice
        : position.invalidationPrice - markPrice;
    return round((distance / markPrice) * 100, 4);
}

function numericPayload(value: unknown): number | undefined {
    return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function average(values: number[]): number {
    if (values.length === 0) return 0;
    return round(sum(values) / values.length, 4);
}

function sum(values: number[]): number {
    return round(values.reduce((total, value) => total + value, 0), 4);
}

function round(value: number, decimals: number): number {
    const factor = 10 ** decimals;
    return Math.round(value * factor) / factor;
}
