import {
    FuturesAlertPayload
} from "../../types/futuresAlerts.js";
import {
    FuturesEntrySignalRecord,
    FuturesPaperPositionRecord,
    FuturesPositionEventRecord
} from "../../types/futuresPersistence.js";

export function formatEntrySignalAlert(
    signal: FuturesEntrySignalRecord,
    position: FuturesPaperPositionRecord
): FuturesAlertPayload {
    return {
        kind: "ENTRY_SIGNAL",
        title: `FUTURES ENTRY SIGNAL: ${signal.symbol} ${signal.side}`,
        symbol: signal.symbol,
        message: [
            `FUTURES ENTRY SIGNAL: ${signal.symbol} ${signal.side}`,
            `Setup: ${signal.setupType}`,
            `Score: ${signal.score}/100`,
            `Risk: ${signal.riskLabel}`,
            `Leverage: ${position.leverage}x paper`,
            `Entry: ${position.entryZoneLow} - ${position.entryZoneHigh}`,
            `Invalidation: ${position.invalidationPrice}`,
            `Estimated liquidation: ${position.estimatedLiquidationPrice}`,
            `Target 1: ${position.target1}`,
            `Target 2: ${position.target2}`,
            `Reason: ${signal.reasons.slice(0, 3).join(", ") || "not provided"}`,
            `Warning: ${signal.warnings.slice(0, 3).join(", ") || "paper mode only"}`
        ].join("\n"),
        metadata: {
            signalId: signal.id,
            positionId: position.id,
            side: signal.side,
            score: signal.score,
            riskLabel: signal.riskLabel
        }
    };
}

export function formatPositionEventAlert(
    position: FuturesPaperPositionRecord,
    event: FuturesPositionEventRecord
): FuturesAlertPayload {
    const eventLabel = event.eventType.replaceAll("_", " ");
    const pnl = numericPayload(event.payload.pnlPercent);
    const leveragedPnl = numericPayload(event.payload.leveragedPnlPercent);
    const reason = typeof event.payload.reason === "string" ? event.payload.reason : event.eventType;

    return {
        kind: event.eventType === "CLOSED" ? "POSITION_CLOSED" : "POSITION_EVENT",
        title: `FUTURES ${eventLabel}: ${position.symbol} ${position.side}`,
        symbol: position.symbol,
        message: [
            `FUTURES ${eventLabel}: ${position.symbol} ${position.side}`,
            `Reason: ${reason}`,
            `Entry: ${position.entryPrice}`,
            `Current mark: ${event.markPrice}`,
            `Underlying PnL: ${pnl === undefined ? "n/a" : `${pnl.toFixed(2)}%`}`,
            `Leveraged PnL: ${leveragedPnl === undefined ? "n/a" : `${leveragedPnl.toFixed(2)}%`}`,
            `Status: ${position.status}`
        ].join("\n"),
        metadata: {
            positionId: position.id,
            signalId: position.signalId,
            eventId: event.id,
            eventType: event.eventType,
            side: position.side
        }
    };
}

export function formatTestAlert(message = "Binance Futures alert delivery test."): FuturesAlertPayload {
    return {
        kind: "TEST",
        title: "FUTURES ALERT TEST",
        message,
        metadata: {
            mode: "paper"
        }
    };
}

function numericPayload(value: unknown): number | undefined {
    return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}
