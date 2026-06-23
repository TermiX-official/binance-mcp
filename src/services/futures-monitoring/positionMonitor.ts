import { BinanceFuturesClient } from "../binance-futures/client.js";
import { dispatchFuturesAlert, FuturesAlertServiceOptions } from "../alerts/futuresAlertService.js";
import { formatPositionEventAlert } from "../alerts/futuresAlertFormatter.js";
import {
    BinanceFuturesStreamManager,
    FuturesLiveSymbolState,
    FuturesStreamKind,
    getFuturesStreamRoute
} from "../binance-futures/streamManager.js";
import {
    calculateSpreadPercent,
    normalizeKline,
    parseRequiredNumber
} from "../binance-futures/normalizer.js";
import { FuturesMonitorRepository } from "../../storage/futuresRepositories.js";
import {
    FuturesMonitorOpenPositionsResult,
    FuturesPositionMarketSnapshot,
    FuturesPositionMonitorConfig,
    FuturesPositionMonitorResult
} from "../../types/futuresMonitoring.js";
import {
    Candle,
    FuturesBookTicker,
    FuturesKlineRaw,
    FuturesOpenInterestResponse,
    FuturesPremiumIndex,
    FuturesTicker24h
} from "../../types/binanceFutures.js";
import { FuturesPositionEventRecord } from "../../types/futuresPersistence.js";
import {
    evaluateFuturesPosition,
    mergeMonitorConfig
} from "./exitRules.js";

type MonitorDependencies = {
    client?: BinanceFuturesClient;
    repository?: FuturesMonitorRepository;
    streamManager?: StreamSnapshotProvider;
    alertOptions?: Omit<FuturesAlertServiceOptions, "repository">;
};

export type StreamSnapshotProvider = Pick<BinanceFuturesStreamManager, "getState" | "isConnected">;

const REQUIRED_STREAM_SNAPSHOT_STREAMS: FuturesStreamKind[] = ["ticker", "bookTicker", "markPrice", "kline_5m"];

export async function monitorOpenFuturesPositions(
    options: Partial<FuturesPositionMonitorConfig> & { symbol?: string; sendAlerts?: boolean } = {},
    dependencies: MonitorDependencies = {}
): Promise<FuturesMonitorOpenPositionsResult> {
    const { symbol, sendAlerts, ...configOverrides } = options;
    const config = mergeMonitorConfig(configOverrides);
    const client = dependencies.client ?? new BinanceFuturesClient();
    const repository = dependencies.repository ?? new FuturesMonitorRepository();
    const positions = await repository.listOpenPositions(symbol);
    const results: FuturesPositionMonitorResult[] = [];
    let writtenEvents = 0;

    for (const position of positions) {
        if (writtenEvents >= config.maxEventsPerRun) break;

        try {
            const entryOpenInterestPromise = getEntryOpenInterest(repository, position.analysisId);
            const [market, existingEvents] = await Promise.all([
                entryOpenInterestPromise.then((entryOpenInterest) => fetchPreferredMarketSnapshot(
                    client,
                    dependencies.streamManager,
                    config,
                    position.symbol,
                    entryOpenInterest
                )),
                repository.getPositionEvents(position.id)
            ]);
            const decision = evaluateFuturesPosition(position, market, existingEvents, config);
            const events: FuturesPositionEventRecord[] = [];
            const trigger = await repository.addPositionEvent({
                positionId: position.id,
                eventType: decision.eventType,
                price: decision.price,
                markPrice: decision.markPrice,
                payload: {
                    ...decision.payload,
                    reason: decision.reason
                }
            });
            events.push(trigger.event);
            writtenEvents += 1;

            let latestPosition = trigger.position;
            if (decision.shouldClose && writtenEvents < config.maxEventsPerRun) {
                const closed = await repository.addPositionEvent({
                    positionId: position.id,
                    eventType: "CLOSED",
                    price: decision.price,
                    markPrice: decision.markPrice,
                    closePosition: true,
                    payload: {
                        ...decision.payload,
                        reason: decision.reason,
                        closedBy: decision.eventType
                    }
                });
                events.push(closed.event);
                latestPosition = closed.position;
                writtenEvents += 1;
            }

            if (sendAlerts !== false) {
                for (const event of events) {
                    await dispatchFuturesAlert(
                        formatPositionEventAlert(latestPosition, event),
                        event.id,
                        {
                            ...dependencies.alertOptions,
                            repository
                        }
                    );
                }
            }

            results.push({
                position: latestPosition,
                market,
                events,
                closed: latestPosition.status === "CLOSED"
            });
        } catch (error) {
            const errorMessage = error instanceof Error ? error.message : String(error);
            const event = await repository.addPositionEvent({
                positionId: position.id,
                eventType: "MONITOR_ERROR",
                price: position.entryPrice,
                markPrice: position.entryPrice,
                payload: {
                    symbol: position.symbol,
                    error: errorMessage
                }
            });
            results.push({
                position: event.position,
                market: fallbackMarketSnapshot(position.symbol, position.entryPrice),
                events: [event.event],
                closed: false
            });
            writtenEvents += 1;
        }
    }

    return {
        monitoredAt: new Date().toISOString(),
        mode: "paper",
        count: results.length,
        results
    };
}

async function fetchPreferredMarketSnapshot(
    client: BinanceFuturesClient,
    streamManager: StreamSnapshotProvider | undefined,
    config: FuturesPositionMonitorConfig,
    symbol: string,
    entryOpenInterest?: number
): Promise<FuturesPositionMarketSnapshot> {
    if (config.preferStreamData && streamManager) {
        const state = streamManager.getState(symbol);
        const fallbackReason = getStreamFallbackReason(streamManager, state, config.streamDataMaxAgeMs);
        if (!fallbackReason && state) {
            return buildStreamMarketSnapshot(client, state, entryOpenInterest, config.streamDataMaxAgeMs);
        }
        return fetchMarketSnapshot(client, symbol, entryOpenInterest, "rest", fallbackReason);
    }

    return fetchMarketSnapshot(client, symbol, entryOpenInterest, "rest");
}

async function fetchMarketSnapshot(
    client: BinanceFuturesClient,
    symbol: string,
    entryOpenInterest?: number,
    marketDataSource: "rest" | "websocket" = "rest",
    restFallbackReason?: string
): Promise<FuturesPositionMarketSnapshot> {
    const [tickerRaw, bookTickerRaw, premiumIndexRaw, openInterestRaw, klinesRaw] = await Promise.all([
        client.ticker24h(symbol),
        client.bookTicker(symbol),
        client.premiumIndex(symbol),
        client.openInterest(symbol),
        client.klines({ symbol, interval: "5m", limit: 21 })
    ]);
    const ticker = first(tickerRaw);
    const bookTicker = first(bookTickerRaw);
    const premiumIndex = first(premiumIndexRaw);
    return buildMarketSnapshot(
        symbol,
        ticker,
        bookTicker,
        premiumIndex,
        openInterestRaw,
        klinesRaw,
        entryOpenInterest,
        marketDataSource,
        restFallbackReason
    );
}

function buildMarketSnapshot(
    symbol: string,
    ticker: FuturesTicker24h,
    bookTicker: FuturesBookTicker,
    premiumIndex: FuturesPremiumIndex,
    openInterestRaw: FuturesOpenInterestResponse,
    klinesRaw: FuturesKlineRaw[],
    entryOpenInterest?: number,
    marketDataSource: "rest" | "websocket" = "rest",
    restFallbackReason?: string
): FuturesPositionMarketSnapshot {
    const bidPrice = parseRequiredNumber(bookTicker.bidPrice);
    const askPrice = parseRequiredNumber(bookTicker.askPrice);
    const now = Date.now();
    const openInterest = parseRequiredNumber(openInterestRaw.openInterest);
    const latestKline = klinesRaw.length > 0 ? normalizeKline(klinesRaw[klinesRaw.length - 1]) : undefined;
    const previousKlines = klinesRaw.slice(0, -1).map(normalizeKline);
    const volumeWindow = previousKlines.slice(-20);
    const averageKlineVolume = volumeWindow.length > 0
        ? volumeWindow.reduce((total, candle) => total + candle.volume, 0) / volumeWindow.length
        : undefined;
    const latestKlineVolume = latestKline?.volume;
    const latestKlineCloseTime = latestKline?.closeTime;
    const latestKlineAgeMs = latestKlineCloseTime === undefined ? undefined : Math.max(0, now - latestKlineCloseTime);
    const sourceTimes = [
        premiumIndex.time,
        ticker.closeTime,
        bookTicker.time,
        openInterestRaw.time,
        latestKlineCloseTime
    ].filter((time): time is number => typeof time === "number" && Number.isFinite(time) && time > 0);
    const sourceTime = sourceTimes.length > 0 ? Math.min(...sourceTimes) : now;
    const relativeVolume = latestKlineVolume !== undefined && averageKlineVolume !== undefined && averageKlineVolume > 0
        ? latestKlineVolume / averageKlineVolume
        : undefined;
    const openInterestChangePercent = entryOpenInterest !== undefined && entryOpenInterest > 0
        ? ((openInterest - entryOpenInterest) / entryOpenInterest) * 100
        : undefined;

    return {
        symbol,
        lastPrice: parseRequiredNumber(ticker.lastPrice),
        markPrice: parseRequiredNumber(premiumIndex.markPrice),
        indexPrice: parseRequiredNumber(premiumIndex.indexPrice),
        bidPrice,
        askPrice,
        spreadPercent: calculateSpreadPercent(bidPrice, askPrice),
        fundingRate: parseRequiredNumber(premiumIndex.lastFundingRate),
        nextFundingTime: premiumIndex.nextFundingTime,
        marketDataSource,
        restFallbackReason,
        sourceTime,
        marketDataAgeMs: Math.max(0, now - sourceTime),
        openInterest,
        entryOpenInterest,
        openInterestChangePercent,
        latestKlineVolume,
        averageKlineVolume,
        relativeVolume,
        latestKlineCloseTime,
        latestKlineAgeMs,
        capturedAt: new Date().toISOString()
    };
}

async function buildStreamMarketSnapshot(
    client: BinanceFuturesClient,
    state: FuturesLiveSymbolState,
    entryOpenInterest: number | undefined,
    streamDataMaxAgeMs: number
): Promise<FuturesPositionMarketSnapshot> {
    const ticker = state.ticker as FuturesTicker24h;
    const bookTicker = state.bookTicker as FuturesBookTicker;
    const premiumIndex = state.markPrice as FuturesPremiumIndex;
    const latestKline = state.klines["5m"] as Candle;
    const openInterestRaw = await fetchOpenInterestSafely(client, state.symbol);
    const openInterest = openInterestRaw ? parseRequiredNumber(openInterestRaw.openInterest) : undefined;
    const openInterestChangePercent = openInterest !== undefined && entryOpenInterest !== undefined && entryOpenInterest > 0
        ? ((openInterest - entryOpenInterest) / entryOpenInterest) * 100
        : undefined;
    const now = Date.now();
    const bidPrice = parseRequiredNumber(bookTicker.bidPrice);
    const askPrice = parseRequiredNumber(bookTicker.askPrice);
    const streamTimes = REQUIRED_STREAM_SNAPSHOT_STREAMS
        .map((stream) => parseIsoTime(state.lastStreamEventAt[stream]))
        .filter((time): time is number => time !== undefined);
    const sourceTime = streamTimes.length > 0 ? Math.min(...streamTimes) : now;
    const streamSnapshotAgeMs = streamTimes.length > 0 ? Math.max(...streamTimes.map((time) => Math.max(0, now - time))) : streamDataMaxAgeMs;
    const previousKlines = getPreviousKlines(state.klineHistory["5m"] ?? [], latestKline);
    const averageKlineVolume = previousKlines.length > 0
        ? previousKlines.reduce((total, candle) => total + candle.volume, 0) / previousKlines.length
        : undefined;
    const latestKlineAgeMs = Math.max(0, now - latestKline.closeTime);
    const relativeVolume = averageKlineVolume !== undefined && averageKlineVolume > 0
        ? latestKline.volume / averageKlineVolume
        : undefined;

    return {
        symbol: state.symbol,
        lastPrice: parseRequiredNumber(ticker.lastPrice),
        markPrice: parseRequiredNumber(premiumIndex.markPrice),
        indexPrice: parseRequiredNumber(premiumIndex.indexPrice),
        bidPrice,
        askPrice,
        spreadPercent: calculateSpreadPercent(bidPrice, askPrice),
        fundingRate: parseRequiredNumber(premiumIndex.lastFundingRate),
        nextFundingTime: premiumIndex.nextFundingTime,
        marketDataSource: "websocket",
        streamSnapshotAgeMs,
        sourceTime,
        marketDataAgeMs: Math.max(0, now - sourceTime),
        openInterest,
        entryOpenInterest,
        openInterestChangePercent,
        latestKlineVolume: latestKline.volume,
        averageKlineVolume,
        relativeVolume,
        latestKlineCloseTime: latestKline.closeTime,
        latestKlineAgeMs,
        capturedAt: new Date().toISOString()
    };
}

function fallbackMarketSnapshot(symbol: string, price: number): FuturesPositionMarketSnapshot {
    const now = Date.now();
    return {
        symbol,
        lastPrice: price,
        markPrice: price,
        indexPrice: price,
        bidPrice: price,
        askPrice: price,
        spreadPercent: 0,
        fundingRate: 0,
        nextFundingTime: 0,
        marketDataSource: "rest",
        sourceTime: now,
        marketDataAgeMs: 0,
        capturedAt: new Date().toISOString()
    };
}

async function getEntryOpenInterest(
    repository: FuturesMonitorRepository,
    analysisId: string
): Promise<number | undefined> {
    const analysis = await repository.getAnalysis(analysisId);
    return analysis?.result.derivatives.openInterest;
}

function first<T>(value: T | T[]): T {
    return Array.isArray(value) ? value[0] : value;
}

function getStreamFallbackReason(
    streamManager: StreamSnapshotProvider,
    state: FuturesLiveSymbolState | undefined,
    streamDataMaxAgeMs: number
): string | undefined {
    if (!state) return "stream state missing";

    for (const stream of REQUIRED_STREAM_SNAPSHOT_STREAMS) {
        if (!streamManager.isConnected(getFuturesStreamRoute(stream))) {
            return `${getFuturesStreamRoute(stream)} stream route disconnected`;
        }
    }

    if (!state.ticker) return "ticker stream cache missing";
    if (!state.bookTicker) return "bookTicker stream cache missing";
    if (!state.markPrice) return "markPrice stream cache missing";
    if (!state.klines["5m"]) return "kline_5m stream cache missing";

    const now = Date.now();
    for (const stream of REQUIRED_STREAM_SNAPSHOT_STREAMS) {
        const streamTime = parseIsoTime(state.lastStreamEventAt[stream]);
        if (streamTime === undefined) return `${stream} stream timestamp missing`;
        const ageMs = Math.max(0, now - streamTime);
        if (ageMs > streamDataMaxAgeMs) return `${stream} stream data stale: ${ageMs}ms`;
    }

    return undefined;
}

async function fetchOpenInterestSafely(
    client: BinanceFuturesClient,
    symbol: string
): Promise<FuturesOpenInterestResponse | undefined> {
    try {
        return await client.openInterest(symbol);
    } catch {
        return undefined;
    }
}

function getPreviousKlines(history: Candle[], latest: Candle): Candle[] {
    return history
        .filter((candle) => candle.closeTime !== latest.closeTime)
        .sort((a, b) => a.closeTime - b.closeTime)
        .slice(-20);
}

function parseIsoTime(value: string | undefined): number | undefined {
    if (!value) return undefined;
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : undefined;
}
