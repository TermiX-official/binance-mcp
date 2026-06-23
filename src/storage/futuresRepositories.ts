import { randomUUID } from "node:crypto";
import { FuturesAlertDeliveryInput, FuturesAlertDeliveryRecord } from "../types/futuresAlerts.js";
import { FuturesSymbolAnalysisResult } from "../types/futuresAnalysis.js";
import {
    FuturesExecutionAuditOutcome,
    FuturesExecutionMode,
    FuturesExecutionAuditRecord
} from "../types/futuresExecution.js";
import {
    AddPositionEventInput,
    AddPositionEventResult,
    FuturesEntrySignalRecord,
    FuturesPaperPositionRecord,
    FuturesPositionEventRecord,
    PublishPaperSignalOptions,
    PublishPaperSignalResult,
    StoredFuturesAnalysis
} from "../types/futuresPersistence.js";
import { FuturesJsonStore } from "./jsonStore.js";

export class FuturesMonitorRepository {
    constructor(private readonly store = new FuturesJsonStore()) {}

    async saveAnalysis(result: FuturesSymbolAnalysisResult): Promise<StoredFuturesAnalysis> {
        return this.store.update((store) => {
            const record: StoredFuturesAnalysis = {
                id: createId("analysis"),
                symbol: result.symbol,
                analyzedAt: result.analyzedAt,
                storedAt: new Date().toISOString(),
                result
            };
            store.analyses.push(record);
            return record;
        });
    }

    async getAnalysis(analysisId: string): Promise<StoredFuturesAnalysis | undefined> {
        const store = await this.store.read();
        return store.analyses.find((analysis) => analysis.id === analysisId);
    }

    async publishPaperSignal(
        analysis: StoredFuturesAnalysis,
        options: PublishPaperSignalOptions
    ): Promise<PublishPaperSignalResult> {
        const sideAnalysis = options.side === "LONG"
            ? analysis.result.long
            : analysis.result.short;

        if (sideAnalysis.score < options.minScore) {
            throw new Error(`${options.side} score ${sideAnalysis.score} is below minimum ${options.minScore}`);
        }

        if (!options.allowWatchOnly && sideAnalysis.rejectionReasons.length > 0) {
            throw new Error(`${options.side} setup has rejection reasons: ${sideAnalysis.rejectionReasons.join("; ")}`);
        }

        return this.store.update((store) => {
            const now = new Date().toISOString();
            const signal: FuturesEntrySignalRecord = {
                id: createId("signal"),
                analysisId: analysis.id,
                symbol: analysis.symbol,
                side: options.side,
                score: sideAnalysis.score,
                riskLabel: sideAnalysis.riskLabel,
                setupType: sideAnalysis.setupType,
                entryPlan: sideAnalysis.entryPlan,
                reasons: sideAnalysis.reasons,
                warnings: sideAnalysis.warnings,
                rejectionReasons: sideAnalysis.rejectionReasons,
                status: "PUBLISHED",
                createdAt: now
            };

            const position: FuturesPaperPositionRecord = {
                id: createId("position"),
                signalId: signal.id,
                analysisId: analysis.id,
                symbol: analysis.symbol,
                side: options.side,
                status: "OPEN",
                entryPrice: signal.entryPlan.entryPrice,
                entryZoneLow: signal.entryPlan.entryZoneLow,
                entryZoneHigh: signal.entryPlan.entryZoneHigh,
                invalidationPrice: signal.entryPlan.invalidationPrice,
                estimatedLiquidationPrice: signal.entryPlan.estimatedLiquidationPrice,
                leverage: signal.entryPlan.leverage,
                target1: signal.entryPlan.target1,
                target2: signal.entryPlan.target2,
                target3: signal.entryPlan.target3,
                openedAt: now,
                updatedAt: now
            };

            const event: FuturesPositionEventRecord = {
                id: createId("event"),
                positionId: position.id,
                signalId: signal.id,
                eventType: "OPENED",
                price: position.entryPrice,
                markPrice: analysis.result.derivatives.markPrice,
                payload: {
                    mode: "paper",
                    riskLabel: signal.riskLabel,
                    setupType: signal.setupType,
                    score: signal.score,
                    leverage: position.leverage
                },
                createdAt: now
            };

            store.entrySignals.push(signal);
            store.paperPositions.push(position);
            store.positionEvents.push(event);

            return {
                analysis,
                signal,
                position,
                event
            };
        });
    }

    async listOpenPositions(symbol?: string): Promise<FuturesPaperPositionRecord[]> {
        const normalizedSymbol = symbol?.trim().toUpperCase();
        const store = await this.store.read();
        return store.paperPositions.filter((position) => {
            if (position.status !== "OPEN") return false;
            return normalizedSymbol ? position.symbol === normalizedSymbol : true;
        });
    }

    async listPositions(symbol?: string): Promise<FuturesPaperPositionRecord[]> {
        const normalizedSymbol = symbol?.trim().toUpperCase();
        const store = await this.store.read();
        return store.paperPositions.filter((position) => normalizedSymbol ? position.symbol === normalizedSymbol : true);
    }

    async getPosition(positionId: string): Promise<FuturesPaperPositionRecord | undefined> {
        const store = await this.store.read();
        return store.paperPositions.find((position) => position.id === positionId);
    }

    async listSignals(symbol?: string): Promise<FuturesEntrySignalRecord[]> {
        const normalizedSymbol = symbol?.trim().toUpperCase();
        const store = await this.store.read();
        return store.entrySignals.filter((signal) => normalizedSymbol ? signal.symbol === normalizedSymbol : true);
    }

    async listPositionEvents(symbol?: string): Promise<FuturesPositionEventRecord[]> {
        const normalizedSymbol = symbol?.trim().toUpperCase();
        const store = await this.store.read();
        if (!normalizedSymbol) return store.positionEvents;

        const matchingPositionIds = new Set(
            store.paperPositions
                .filter((position) => position.symbol === normalizedSymbol)
                .map((position) => position.id)
        );
        return store.positionEvents.filter((event) => matchingPositionIds.has(event.positionId));
    }

    async getPositionEvents(positionId: string): Promise<FuturesPositionEventRecord[]> {
        const store = await this.store.read();
        return store.positionEvents.filter((event) => event.positionId === positionId);
    }

    async addPositionEvent(input: AddPositionEventInput): Promise<AddPositionEventResult> {
        return this.store.update((store) => {
            const position = store.paperPositions.find((item) => item.id === input.positionId);
            if (!position) throw new Error(`Position not found: ${input.positionId}`);
            if (input.closePosition && position.status === "CLOSED") {
                throw new Error(`Position is already closed: ${input.positionId}`);
            }

            const now = new Date().toISOString();
            const event: FuturesPositionEventRecord = {
                id: createId("event"),
                positionId: position.id,
                signalId: position.signalId,
                eventType: input.eventType,
                price: input.price,
                markPrice: input.markPrice,
                payload: input.payload,
                createdAt: now
            };

            if (input.closePosition) {
                position.status = "CLOSED";
                position.closedAt = now;
            }
            position.updatedAt = now;
            store.positionEvents.push(event);

            return {
                position,
                event
            };
        });
    }

    async recordAlertDelivery(input: FuturesAlertDeliveryInput): Promise<FuturesAlertDeliveryRecord> {
        return this.store.update((store) => {
            const record: FuturesAlertDeliveryRecord = {
                id: createId("alert"),
                ...input,
                createdAt: new Date().toISOString()
            };
            store.alertDeliveries.push(record);
            return record;
        });
    }

    async recordExecutionAudit(
        input: Omit<FuturesExecutionAuditRecord, "id" | "createdAt">
    ): Promise<FuturesExecutionAuditRecord> {
        return this.store.update((store) => {
            const record: FuturesExecutionAuditRecord = {
                id: createId("execution"),
                createdAt: new Date().toISOString(),
                ...input
            };
            store.executionAuditLogs.push(record);
            return record;
        });
    }

    async listExecutionAuditLogs(filter: {
        mode?: FuturesExecutionMode;
        symbol?: string;
        positionId?: string;
        outcome?: FuturesExecutionAuditOutcome;
        limit?: number;
    } = {}): Promise<FuturesExecutionAuditRecord[]> {
        const normalizedMode = filter.mode;
        const normalizedSymbol = filter.symbol?.trim().toUpperCase();
        const normalizedPositionId = filter.positionId?.trim();
        const store = await this.store.read();
        const logs = store.executionAuditLogs.filter((record) => {
            if (normalizedMode && record.mode !== normalizedMode) return false;
            if (normalizedSymbol && record.symbol !== normalizedSymbol) return false;
            if (normalizedPositionId && record.positionId !== normalizedPositionId) return false;
            if (filter.outcome && record.outcome !== filter.outcome) return false;
            return true;
        });

        if (filter.limit === undefined) return logs;
        return logs.slice(0, Math.max(0, filter.limit));
    }

    async listAlertDeliveries(symbol?: string): Promise<FuturesAlertDeliveryRecord[]> {
        const normalizedSymbol = symbol?.trim().toUpperCase();
        const store = await this.store.read();
        return store.alertDeliveries.filter((delivery) => normalizedSymbol ? delivery.symbol === normalizedSymbol : true);
    }
}

function createId(prefix: string): string {
    return `${prefix}_${Date.now()}_${randomUUID()}`;
}
