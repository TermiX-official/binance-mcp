import { BinanceFuturesClient } from "../binance-futures/client.js";
import { parseRequiredNumber } from "../binance-futures/normalizer.js";
import { dispatchFuturesAlert, FuturesAlertServiceOptions } from "../alerts/futuresAlertService.js";
import { formatPositionEventAlert } from "../alerts/futuresAlertFormatter.js";
import { calculatePnlPercent } from "../futures-monitoring/exitRules.js";
import { FuturesMonitorRepository } from "../../storage/futuresRepositories.js";
import {
    FuturesManualCloseOptions,
    FuturesManualCloseResult
} from "../../types/futuresRisk.js";

type ManualCloseDependencies = {
    client?: BinanceFuturesClient;
    repository?: FuturesMonitorRepository;
    alertOptions?: Omit<FuturesAlertServiceOptions, "repository">;
};

export async function closeFuturesPaperPosition(
    options: FuturesManualCloseOptions,
    dependencies: ManualCloseDependencies = {}
): Promise<FuturesManualCloseResult> {
    const repository = dependencies.repository ?? new FuturesMonitorRepository();
    const position = await repository.getPosition(options.positionId);
    if (!position) throw new Error(`Position not found: ${options.positionId}`);
    if (position.status === "CLOSED") throw new Error(`Position is already closed: ${options.positionId}`);

    const market = options.markPrice === undefined || options.price === undefined
        ? await fetchCloseMarket(dependencies.client ?? new BinanceFuturesClient(), position.symbol)
        : { price: options.price, markPrice: options.markPrice };

    const markPrice = options.markPrice ?? market.markPrice;
    const price = options.price ?? market.price;
    const pnlPercent = calculatePnlPercent(position, markPrice);
    const leveragedPnlPercent = round(pnlPercent * position.leverage, 4);
    const closed = await repository.addPositionEvent({
        positionId: position.id,
        eventType: "CLOSED",
        price,
        markPrice,
        closePosition: true,
        payload: {
            closedBy: "MANUAL",
            reason: options.reason,
            pnlPercent,
            leveragedPnlPercent,
            entryPrice: position.entryPrice,
            leverage: position.leverage
        }
    });

    if (options.sendAlerts !== false) {
        await dispatchFuturesAlert(
            formatPositionEventAlert(closed.position, closed.event),
            closed.event.id,
            {
                ...dependencies.alertOptions,
                repository
            }
        );
    }

    return {
        status: "closed",
        mode: "paper",
        position: closed.position,
        event: closed.event
    };
}

async function fetchCloseMarket(client: BinanceFuturesClient, symbol: string): Promise<{ price: number; markPrice: number }> {
    const [tickerRaw, premiumIndexRaw] = await Promise.all([
        client.ticker24h(symbol),
        client.premiumIndex(symbol)
    ]);
    const ticker = Array.isArray(tickerRaw) ? tickerRaw[0] : tickerRaw;
    const premiumIndex = Array.isArray(premiumIndexRaw) ? premiumIndexRaw[0] : premiumIndexRaw;

    return {
        price: parseRequiredNumber(ticker.lastPrice),
        markPrice: parseRequiredNumber(premiumIndex.markPrice)
    };
}

function round(value: number, decimals: number): number {
    const factor = 10 ** decimals;
    return Math.round(value * factor) / factor;
}
