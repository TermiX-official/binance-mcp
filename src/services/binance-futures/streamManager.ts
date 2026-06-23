import {
    Candle,
    FuturesBookTicker,
    FuturesDepthResponse,
    FuturesForceOrder,
    FuturesInterval,
    FuturesKlineRaw,
    FuturesPremiumIndex,
    FuturesTicker24h
} from "../../types/binanceFutures.js";
import { BinanceFuturesClient } from "./client.js";
import { normalizeKline } from "./normalizer.js";

export type FuturesStreamKind =
    | "ticker"
    | "bookTicker"
    | "markPrice"
    | "kline_1m"
    | "kline_5m"
    | "depth"
    | "forceOrder";

export type FuturesStreamRoute = "market" | "public";
export type FuturesStreamSource = "websocket" | "rest";

export type FuturesWebSocketLike = {
    close: (code?: number, reason?: string) => void;
    addEventListener?: (type: "open" | "message" | "error" | "close", listener: (event: unknown) => void) => void;
    removeEventListener?: (type: "open" | "message" | "error" | "close", listener: (event: unknown) => void) => void;
    onopen?: (event: unknown) => void;
    onmessage?: (event: unknown) => void;
    onerror?: (event: unknown) => void;
    onclose?: (event: unknown) => void;
};

export type FuturesWebSocketFactory = (url: string) => FuturesWebSocketLike;

export type FuturesLiveSymbolState = {
    symbol: string;
    ticker?: FuturesTicker24h;
    bookTicker?: FuturesBookTicker;
    markPrice?: FuturesPremiumIndex;
    klines: Partial<Record<Extract<FuturesInterval, "1m" | "5m">, Candle>>;
    klineHistory: Partial<Record<Extract<FuturesInterval, "1m" | "5m">, Candle[]>>;
    depth?: FuturesDepthResponse;
    forceOrder?: FuturesForceOrder;
    updatedAt?: string;
    lastEventTime?: number;
    lastStreamEventAt: Partial<Record<FuturesStreamKind, string>>;
    lastRestFallbackAt?: string;
};

export type FuturesStreamUpdate = {
    source: FuturesStreamSource;
    route?: FuturesStreamRoute;
    streamName?: string;
    stream: FuturesStreamKind;
    symbol: string;
    eventTime?: number;
    receivedAt: string;
    data: FuturesTicker24h | FuturesBookTicker | FuturesPremiumIndex | Candle | FuturesDepthResponse | FuturesForceOrder;
    state: FuturesLiveSymbolState;
};

export type FuturesStreamStatus =
    | {
        type: "connected" | "disconnected" | "reconnecting" | "closed";
        route: FuturesStreamRoute;
        url: string;
        at: string;
        reason?: string;
    }
    | {
        type: "error" | "message_error" | "fallback_error";
        route?: FuturesStreamRoute;
        url?: string;
        at: string;
        error: string;
    };

export type FuturesStreamConnectionSpec = {
    route: FuturesStreamRoute;
    streams: string[];
    url: string;
};

export type FuturesRestFallbackPollResult = {
    polledAt: string;
    symbols: string[];
    updates: FuturesStreamUpdate[];
    errors: Array<{
        symbol: string;
        stream: FuturesStreamKind;
        error: string;
    }>;
};

export type BinanceFuturesStreamManagerOptions = {
    symbols: string[];
    streams?: FuturesStreamKind[];
    wsBaseUrl?: string;
    client?: BinanceFuturesClient;
    webSocketFactory?: FuturesWebSocketFactory;
    enableRestFallback?: boolean;
    restFallbackIntervalMs?: number;
    pollRestFallbackOnStart?: boolean;
    autoReconnect?: boolean;
    reconnectDelayMs?: number;
    depthLimit?: number;
};

type StreamConnection = {
    route: FuturesStreamRoute;
    url: string;
    socket: FuturesWebSocketLike;
    connected: boolean;
};

const DEFAULT_WS_BASE_URL = "wss://fstream.binance.com";
const DEFAULT_STREAMS: FuturesStreamKind[] = [
    "ticker",
    "bookTicker",
    "markPrice",
    "kline_1m",
    "kline_5m",
    "depth",
    "forceOrder"
];

export class BinanceFuturesStreamManager {
    private readonly symbols: string[];
    private readonly streams: FuturesStreamKind[];
    private readonly wsBaseUrl: string;
    private readonly client: BinanceFuturesClient;
    private readonly webSocketFactory: FuturesWebSocketFactory;
    private readonly enableRestFallback: boolean;
    private readonly restFallbackIntervalMs: number;
    private readonly pollRestFallbackOnStart: boolean;
    private readonly autoReconnect: boolean;
    private readonly reconnectDelayMs: number;
    private readonly depthLimit: number;
    private readonly states = new Map<string, FuturesLiveSymbolState>();
    private readonly eventListeners = new Set<(update: FuturesStreamUpdate) => void>();
    private readonly statusListeners = new Set<(status: FuturesStreamStatus) => void>();
    private readonly connections = new Map<FuturesStreamRoute, StreamConnection>();
    private stopping = false;
    private restFallbackTimer?: NodeJS.Timeout;

    constructor(options: BinanceFuturesStreamManagerOptions) {
        this.symbols = normalizeSymbols(options.symbols);
        if (this.symbols.length === 0) throw new Error("At least one futures symbol is required");

        this.streams = unique(options.streams ?? DEFAULT_STREAMS);
        if (this.streams.length === 0) throw new Error("At least one futures stream is required");

        this.wsBaseUrl = trimTrailingSlash(options.wsBaseUrl ?? process.env.BINANCE_FUTURES_WS_BASE_URL ?? DEFAULT_WS_BASE_URL);
        this.client = options.client ?? new BinanceFuturesClient();
        this.webSocketFactory = options.webSocketFactory ?? createDefaultWebSocket;
        this.enableRestFallback = options.enableRestFallback ?? true;
        this.restFallbackIntervalMs = Math.max(1_000, Math.floor(options.restFallbackIntervalMs ?? 30_000));
        this.pollRestFallbackOnStart = options.pollRestFallbackOnStart ?? false;
        this.autoReconnect = options.autoReconnect ?? true;
        this.reconnectDelayMs = Math.max(1_000, Math.floor(options.reconnectDelayMs ?? 5_000));
        this.depthLimit = Math.max(5, Math.floor(options.depthLimit ?? 20));

        for (const symbol of this.symbols) {
            this.states.set(symbol, emptyState(symbol));
        }
    }

    start(): FuturesStreamConnectionSpec[] {
        this.stopping = false;
        const specs = buildFuturesStreamConnectionSpecs({
            symbols: this.symbols,
            streams: this.streams,
            wsBaseUrl: this.wsBaseUrl
        });

        for (const spec of specs) {
            this.openConnection(spec);
        }

        if (this.enableRestFallback) {
            if (this.pollRestFallbackOnStart) {
                void this.pollFallbackOnce();
            }
            this.restFallbackTimer ??= setInterval(() => {
                void this.pollFallbackOnce();
            }, this.restFallbackIntervalMs);
        }

        return specs;
    }

    stop(): void {
        this.stopping = true;
        if (this.restFallbackTimer) {
            clearInterval(this.restFallbackTimer);
            this.restFallbackTimer = undefined;
        }

        for (const connection of this.connections.values()) {
            connection.socket.close(1000, "futures stream manager stopped");
            this.emitStatus({
                type: "closed",
                route: connection.route,
                url: connection.url,
                at: nowIso()
            });
        }
        this.connections.clear();
    }

    onEvent(listener: (update: FuturesStreamUpdate) => void): () => void {
        this.eventListeners.add(listener);
        return () => this.eventListeners.delete(listener);
    }

    onStatus(listener: (status: FuturesStreamStatus) => void): () => void {
        this.statusListeners.add(listener);
        return () => this.statusListeners.delete(listener);
    }

    getState(symbol: string): FuturesLiveSymbolState | undefined {
        return this.states.get(normalizeSymbol(symbol));
    }

    getStates(): FuturesLiveSymbolState[] {
        return Array.from(this.states.values()).map(cloneState);
    }

    isConnected(route?: FuturesStreamRoute): boolean {
        if (route) return this.connections.get(route)?.connected === true;
        const requiredRoutes = unique(this.streams.map(getFuturesStreamRoute));
        return requiredRoutes.every((requiredRoute) => this.connections.get(requiredRoute)?.connected === true);
    }

    async pollFallbackOnce(symbols = this.symbols): Promise<FuturesRestFallbackPollResult> {
        const normalizedSymbols = normalizeSymbols(symbols);
        const polledAt = nowIso();
        const updates: FuturesStreamUpdate[] = [];
        const errors: FuturesRestFallbackPollResult["errors"] = [];

        for (const symbol of normalizedSymbols) {
            for (const stream of this.streams) {
                try {
                    const update = await this.fetchRestUpdate(symbol, stream);
                    if (update) updates.push(update);
                } catch (error) {
                    const message = error instanceof Error ? error.message : String(error);
                    errors.push({ symbol, stream, error: message });
                    this.emitStatus({
                        type: "fallback_error",
                        at: nowIso(),
                        error: `${symbol} ${stream}: ${message}`
                    });
                }
            }
        }

        return {
            polledAt,
            symbols: normalizedSymbols,
            updates,
            errors
        };
    }

    private openConnection(spec: FuturesStreamConnectionSpec): void {
        const existing = this.connections.get(spec.route);
        if (existing) existing.socket.close(1000, "reopening futures stream route");

        let socket: FuturesWebSocketLike;
        try {
            socket = this.webSocketFactory(spec.url);
        } catch (error) {
            this.emitStatus({
                type: "error",
                route: spec.route,
                url: spec.url,
                at: nowIso(),
                error: error instanceof Error ? error.message : String(error)
            });
            if (this.enableRestFallback) void this.pollFallbackOnce();
            return;
        }

        const connection: StreamConnection = {
            route: spec.route,
            url: spec.url,
            socket,
            connected: false
        };
        this.connections.set(spec.route, connection);

        addSocketListener(socket, "open", () => {
            connection.connected = true;
            this.emitStatus({
                type: "connected",
                route: spec.route,
                url: spec.url,
                at: nowIso()
            });
        });
        addSocketListener(socket, "message", (event) => this.handleMessage(spec.route, spec.url, event));
        addSocketListener(socket, "error", (event) => {
            this.emitStatus({
                type: "error",
                route: spec.route,
                url: spec.url,
                at: nowIso(),
                error: describeSocketEvent(event)
            });
        });
        addSocketListener(socket, "close", (event) => {
            connection.connected = false;
            this.connections.delete(spec.route);
            this.emitStatus({
                type: "disconnected",
                route: spec.route,
                url: spec.url,
                at: nowIso(),
                reason: describeSocketEvent(event)
            });

            if (this.enableRestFallback) void this.pollFallbackOnce();
            if (!this.stopping && this.autoReconnect) {
                this.emitStatus({
                    type: "reconnecting",
                    route: spec.route,
                    url: spec.url,
                    at: nowIso()
                });
                setTimeout(() => {
                    if (!this.stopping) this.openConnection(spec);
                }, this.reconnectDelayMs);
            }
        });
    }

    private handleMessage(route: FuturesStreamRoute, url: string, event: unknown): void {
        try {
            const payload = JSON.parse(toText(getMessageData(event)));
            const streamName = typeof payload.stream === "string" ? payload.stream : undefined;
            const data = payload.data ?? payload;
            const update = buildWebSocketUpdate(route, streamName, data, (symbol) => this.ensureState(symbol));
            this.emitUpdate(update);
        } catch (error) {
            this.emitStatus({
                type: "message_error",
                route,
                url,
                at: nowIso(),
                error: error instanceof Error ? error.message : String(error)
            });
        }
    }

    private async fetchRestUpdate(symbol: string, stream: FuturesStreamKind): Promise<FuturesStreamUpdate | undefined> {
        const receivedAt = nowIso();

        if (stream === "ticker") {
            const data = first(await this.client.ticker24h(symbol));
            return this.recordUpdate({
                source: "rest",
                stream,
                symbol,
                eventTime: data.closeTime,
                receivedAt,
                data
            });
        }

        if (stream === "bookTicker") {
            const data = first(await this.client.bookTicker(symbol));
            return this.recordUpdate({
                source: "rest",
                stream,
                symbol,
                eventTime: data.time,
                receivedAt,
                data
            });
        }

        if (stream === "markPrice") {
            const data = first(await this.client.premiumIndex(symbol));
            return this.recordUpdate({
                source: "rest",
                stream,
                symbol,
                eventTime: data.time,
                receivedAt,
                data
            });
        }

        if (stream === "depth") {
            const data = await this.client.depth(symbol, this.depthLimit);
            return this.recordUpdate({
                source: "rest",
                stream,
                symbol,
                eventTime: data.E ?? data.T,
                receivedAt,
                data
            });
        }

        if (stream === "kline_1m" || stream === "kline_5m") {
            const interval = stream === "kline_1m" ? "1m" : "5m";
            const klines = await this.client.klines({ symbol, interval, limit: 21 });
            const candles = klines.map(normalizeKline);
            const data = candles.at(-1);
            if (!data) throw new Error(`No ${interval} kline returned`);
            this.ensureState(symbol).klineHistory[interval] = candles.slice(-21);
            return this.recordUpdate({
                source: "rest",
                stream,
                symbol,
                eventTime: data.closeTime,
                receivedAt,
                data
            });
        }

        return undefined;
    }

    private recordUpdate(update: Omit<FuturesStreamUpdate, "state">): FuturesStreamUpdate {
        const state = this.ensureState(update.symbol);
        applyUpdate(state, update.stream, update.data, update.receivedAt, update.eventTime, update.source);
        const fullUpdate: FuturesStreamUpdate = {
            ...update,
            state: cloneState(state)
        };
        this.emitUpdate(fullUpdate);
        return fullUpdate;
    }

    private ensureState(symbol: string): FuturesLiveSymbolState {
        const normalized = normalizeSymbol(symbol);
        const existing = this.states.get(normalized);
        if (existing) return existing;
        const next = emptyState(normalized);
        this.states.set(normalized, next);
        return next;
    }

    private emitUpdate(update: FuturesStreamUpdate): void {
        for (const listener of this.eventListeners) listener(update);
    }

    private emitStatus(status: FuturesStreamStatus): void {
        for (const listener of this.statusListeners) listener(status);
    }
}

export function buildFuturesStreamConnectionSpecs(options: {
    symbols: string[];
    streams?: FuturesStreamKind[];
    wsBaseUrl?: string;
}): FuturesStreamConnectionSpec[] {
    const symbols = normalizeSymbols(options.symbols);
    const streams = unique(options.streams ?? DEFAULT_STREAMS);
    const wsBaseUrl = trimTrailingSlash(options.wsBaseUrl ?? DEFAULT_WS_BASE_URL);
    const byRoute = new Map<FuturesStreamRoute, string[]>();

    for (const symbol of symbols) {
        for (const stream of streams) {
            const route = getFuturesStreamRoute(stream);
            const names = byRoute.get(route) ?? [];
            names.push(buildFuturesStreamName(symbol, stream));
            byRoute.set(route, names);
        }
    }

    return Array.from(byRoute.entries()).map(([route, streamNames]) => ({
        route,
        streams: streamNames,
        url: `${wsBaseUrl}/${route}/stream?streams=${streamNames.join("/")}`
    }));
}

export function buildFuturesStreamName(symbol: string, stream: FuturesStreamKind): string {
    const normalized = normalizeSymbol(symbol).toLowerCase();
    if (stream === "ticker") return `${normalized}@ticker`;
    if (stream === "bookTicker") return `${normalized}@bookTicker`;
    if (stream === "markPrice") return `${normalized}@markPrice`;
    if (stream === "kline_1m") return `${normalized}@kline_1m`;
    if (stream === "kline_5m") return `${normalized}@kline_5m`;
    if (stream === "depth") return `${normalized}@depth`;
    return `${normalized}@forceOrder`;
}

export function getFuturesStreamRoute(stream: FuturesStreamKind): FuturesStreamRoute {
    return stream === "bookTicker" || stream === "depth" ? "public" : "market";
}

function buildWebSocketUpdate(
    route: FuturesStreamRoute,
    streamName: string | undefined,
    data: Record<string, unknown>,
    getState: (symbol: string) => FuturesLiveSymbolState
): FuturesStreamUpdate {
    const parsed = parseStreamIdentity(streamName, data);
    const receivedAt = nowIso();
    const normalizedData = normalizeStreamData(parsed.stream, parsed.symbol, data);
    const eventTime = getEventTime(parsed.stream, normalizedData);
    const state = getState(parsed.symbol);
    applyUpdate(state, parsed.stream, normalizedData, receivedAt, eventTime, "websocket");

    return {
        source: "websocket",
        route,
        streamName,
        stream: parsed.stream,
        symbol: parsed.symbol,
        eventTime,
        receivedAt,
        data: normalizedData,
        state: cloneState(state)
    };
}

function parseStreamIdentity(streamName: string | undefined, data: Record<string, unknown>): {
    symbol: string;
    stream: FuturesStreamKind;
} {
    if (streamName) {
        const [rawSymbol, rawStream] = streamName.split("@");
        if (!rawSymbol || !rawStream) throw new Error(`Invalid futures stream name: ${streamName}`);
        return {
            symbol: normalizeSymbol(rawSymbol),
            stream: parseStreamKind(rawStream)
        };
    }

    const symbol = typeof data.s === "string" ? data.s : undefined;
    if (!symbol) throw new Error("Futures stream payload is missing symbol");
    const eventType = typeof data.e === "string" ? data.e : undefined;
    return {
        symbol: normalizeSymbol(symbol),
        stream: parseEventType(eventType)
    };
}

function parseStreamKind(value: string): FuturesStreamKind {
    if (value === "ticker") return "ticker";
    if (value === "bookTicker") return "bookTicker";
    if (value === "markPrice") return "markPrice";
    if (value === "kline_1m") return "kline_1m";
    if (value === "kline_5m") return "kline_5m";
    if (value === "depth" || value.startsWith("depth@")) return "depth";
    if (value === "forceOrder") return "forceOrder";
    throw new Error(`Unsupported futures stream: ${value}`);
}

function parseEventType(eventType: string | undefined): FuturesStreamKind {
    if (eventType === "24hrTicker") return "ticker";
    if (eventType === "bookTicker") return "bookTicker";
    if (eventType === "markPriceUpdate") return "markPrice";
    if (eventType === "depthUpdate") return "depth";
    if (eventType === "forceOrder") return "forceOrder";
    if (eventType === "kline") return "kline_1m";
    throw new Error(`Unsupported futures stream event type: ${eventType ?? "unknown"}`);
}

function normalizeStreamData(
    stream: FuturesStreamKind,
    symbol: string,
    data: Record<string, unknown>
): FuturesStreamUpdate["data"] {
    if (stream === "ticker") {
        return {
            symbol,
            priceChange: stringValue(data.p),
            priceChangePercent: stringValue(data.P),
            weightedAvgPrice: stringValue(data.w),
            lastPrice: stringValue(data.c),
            lastQty: optionalString(data.Q),
            openPrice: optionalString(data.o),
            highPrice: optionalString(data.h),
            lowPrice: optionalString(data.l),
            volume: stringValue(data.v),
            quoteVolume: stringValue(data.q),
            openTime: optionalNumber(data.O),
            closeTime: optionalNumber(data.C) ?? optionalNumber(data.E),
            firstId: optionalNumber(data.F),
            lastId: optionalNumber(data.L),
            count: numberValue(data.n)
        };
    }

    if (stream === "bookTicker") {
        return {
            symbol,
            bidPrice: stringValue(data.b),
            bidQty: stringValue(data.B),
            askPrice: stringValue(data.a),
            askQty: stringValue(data.A),
            time: optionalNumber(data.T) ?? optionalNumber(data.E)
        };
    }

    if (stream === "markPrice") {
        return {
            symbol,
            markPrice: stringValue(data.p),
            indexPrice: stringValue(data.i),
            estimatedSettlePrice: optionalString(data.P),
            lastFundingRate: stringValue(data.r),
            interestRate: optionalString(data.I),
            nextFundingTime: numberValue(data.T),
            time: optionalNumber(data.E) ?? Date.now()
        };
    }

    if (stream === "depth") {
        return {
            lastUpdateId: numberValue(data.u),
            E: optionalNumber(data.E),
            T: optionalNumber(data.T),
            bids: priceLevels(data.b),
            asks: priceLevels(data.a)
        };
    }

    if (stream === "forceOrder") {
        const order = objectValue(data.o);
        return {
            eventType: "forceOrder",
            eventTime: optionalNumber(data.E) ?? Date.now(),
            symbol,
            side: stringValue(order.S),
            orderType: stringValue(order.o),
            timeInForce: stringValue(order.f),
            originalQuantity: stringValue(order.q),
            price: stringValue(order.p),
            averagePrice: stringValue(order.ap),
            orderStatus: stringValue(order.X),
            lastFilledQuantity: stringValue(order.l),
            filledAccumulatedQuantity: stringValue(order.z),
            tradeTime: numberValue(order.T)
        };
    }

    const kline = objectValue(data.k);
    return normalizeKline([
        numberValue(kline.t),
        stringValue(kline.o),
        stringValue(kline.h),
        stringValue(kline.l),
        stringValue(kline.c),
        stringValue(kline.v),
        numberValue(kline.T),
        stringValue(kline.q),
        numberValue(kline.n),
        stringValue(kline.V),
        stringValue(kline.Q),
        "0"
    ] satisfies FuturesKlineRaw);
}

function applyUpdate(
    state: FuturesLiveSymbolState,
    stream: FuturesStreamKind,
    data: FuturesStreamUpdate["data"],
    receivedAt: string,
    eventTime: number | undefined,
    source: FuturesStreamSource
): void {
    if (stream === "ticker") state.ticker = data as FuturesTicker24h;
    if (stream === "bookTicker") state.bookTicker = data as FuturesBookTicker;
    if (stream === "markPrice") state.markPrice = data as FuturesPremiumIndex;
    if (stream === "depth") state.depth = data as FuturesDepthResponse;
    if (stream === "forceOrder") state.forceOrder = data as FuturesForceOrder;
    if (stream === "kline_1m") state.klines["1m"] = data as Candle;
    if (stream === "kline_1m") appendKline(state, "1m", data as Candle);
    if (stream === "kline_5m") state.klines["5m"] = data as Candle;
    if (stream === "kline_5m") appendKline(state, "5m", data as Candle);

    state.updatedAt = receivedAt;
    state.lastEventTime = eventTime;
    state.lastStreamEventAt[stream] = receivedAt;
    if (source === "rest") state.lastRestFallbackAt = receivedAt;
}

function getEventTime(stream: FuturesStreamKind, data: FuturesStreamUpdate["data"]): number | undefined {
    if (stream === "ticker") return (data as FuturesTicker24h).closeTime;
    if (stream === "bookTicker") return (data as FuturesBookTicker).time;
    if (stream === "markPrice") return (data as FuturesPremiumIndex).time;
    if (stream === "depth") return (data as FuturesDepthResponse).E ?? (data as FuturesDepthResponse).T;
    if (stream === "forceOrder") return (data as FuturesForceOrder).eventTime;
    return (data as Candle).closeTime;
}

function createDefaultWebSocket(url: string): FuturesWebSocketLike {
    const WebSocketConstructor = globalThis.WebSocket;
    if (!WebSocketConstructor) {
        throw new Error("Global WebSocket is not available in this Node.js runtime");
    }
    return new WebSocketConstructor(url) as unknown as FuturesWebSocketLike;
}

function addSocketListener(
    socket: FuturesWebSocketLike,
    type: "open" | "message" | "error" | "close",
    listener: (event: unknown) => void
): void {
    if (socket.addEventListener) {
        socket.addEventListener(type, listener);
        return;
    }
    socket[`on${type}`] = listener;
}

function getMessageData(event: unknown): unknown {
    if (typeof event === "object" && event !== null && "data" in event) {
        return (event as { data: unknown }).data;
    }
    return event;
}

function toText(value: unknown): string {
    if (typeof value === "string") return value;
    if (value instanceof Uint8Array) return Buffer.from(value).toString("utf8");
    if (value instanceof ArrayBuffer) return Buffer.from(value).toString("utf8");
    return String(value);
}

function describeSocketEvent(event: unknown): string {
    if (event instanceof Error) return event.message;
    if (typeof event === "object" && event !== null) {
        if ("message" in event && typeof (event as { message?: unknown }).message === "string") {
            return (event as { message: string }).message;
        }
        if ("reason" in event && typeof (event as { reason?: unknown }).reason === "string") {
            return (event as { reason: string }).reason;
        }
        if ("code" in event) return `code ${String((event as { code: unknown }).code)}`;
    }
    return "socket event";
}

function first<T>(value: T | T[]): T {
    return Array.isArray(value) ? value[0] : value;
}

function emptyState(symbol: string): FuturesLiveSymbolState {
    return {
        symbol,
        klines: {},
        klineHistory: {},
        lastStreamEventAt: {}
    };
}

function cloneState(state: FuturesLiveSymbolState): FuturesLiveSymbolState {
    return {
        ...state,
        klines: { ...state.klines },
        klineHistory: {
            "1m": state.klineHistory["1m"]?.slice(),
            "5m": state.klineHistory["5m"]?.slice()
        },
        lastStreamEventAt: { ...state.lastStreamEventAt }
    };
}

function appendKline(
    state: FuturesLiveSymbolState,
    interval: Extract<FuturesInterval, "1m" | "5m">,
    candle: Candle
): void {
    const existing = state.klineHistory[interval] ?? [];
    const withoutDuplicate = existing.filter((item) => item.closeTime !== candle.closeTime);
    state.klineHistory[interval] = [...withoutDuplicate, candle]
        .sort((a, b) => a.closeTime - b.closeTime)
        .slice(-21);
}

function normalizeSymbols(symbols: string[]): string[] {
    return unique(symbols.map(normalizeSymbol).filter(Boolean));
}

function normalizeSymbol(symbol: string): string {
    return symbol.trim().toUpperCase();
}

function trimTrailingSlash(value: string): string {
    return value.replace(/\/+$/, "");
}

function unique<T>(values: T[]): T[] {
    return Array.from(new Set(values));
}

function nowIso(): string {
    return new Date().toISOString();
}

function objectValue(value: unknown): Record<string, unknown> {
    if (typeof value === "object" && value !== null) return value as Record<string, unknown>;
    throw new Error("Expected object payload");
}

function stringValue(value: unknown): string {
    if (typeof value === "string") return value;
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
    throw new Error("Expected string payload field");
}

function optionalString(value: unknown): string | undefined {
    if (value === undefined || value === null) return undefined;
    return stringValue(value);
}

function numberValue(value: unknown): number {
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value !== "") {
        const parsed = Number(value);
        if (Number.isFinite(parsed)) return parsed;
    }
    throw new Error("Expected numeric payload field");
}

function optionalNumber(value: unknown): number | undefined {
    if (value === undefined || value === null || value === "") return undefined;
    return numberValue(value);
}

function priceLevels(value: unknown): Array<[string, string]> {
    if (!Array.isArray(value)) throw new Error("Expected price level array");
    return value.map((level) => {
        if (!Array.isArray(level) || level.length < 2) throw new Error("Invalid price level");
        return [stringValue(level[0]), stringValue(level[1])];
    });
}
