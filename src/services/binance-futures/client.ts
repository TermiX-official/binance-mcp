import {
    FuturesBookTicker,
    FuturesDepthResponse,
    FuturesExchangeInfoResponse,
    FuturesInterval,
    FuturesKlineRaw,
    FuturesOpenInterestResponse,
    FuturesPremiumIndex,
    FuturesTicker24h
} from "../../types/binanceFutures.js";

type FetchLike = (input: string | URL, init?: RequestInit) => Promise<Response>;

export type KlineRequest = {
    symbol: string;
    interval: FuturesInterval;
    startTime?: number;
    endTime?: number;
    limit?: number;
};

export class BinanceFuturesClient {
    private readonly baseUrl: string;
    private readonly fetchFn: FetchLike;

    constructor(options: { baseUrl?: string; fetchFn?: FetchLike } = {}) {
        this.baseUrl = options.baseUrl ?? process.env.BINANCE_FUTURES_BASE_URL ?? "https://fapi.binance.com";
        this.fetchFn = options.fetchFn ?? fetch;
    }

    async exchangeInfo(): Promise<FuturesExchangeInfoResponse> {
        return this.getJson<FuturesExchangeInfoResponse>("/fapi/v1/exchangeInfo");
    }

    async ticker24h(symbol?: string): Promise<FuturesTicker24h | FuturesTicker24h[]> {
        return this.getJson<FuturesTicker24h | FuturesTicker24h[]>("/fapi/v1/ticker/24hr", { symbol });
    }

    async bookTicker(symbol?: string): Promise<FuturesBookTicker | FuturesBookTicker[]> {
        return this.getJson<FuturesBookTicker | FuturesBookTicker[]>("/fapi/v1/ticker/bookTicker", { symbol });
    }

    async premiumIndex(symbol?: string): Promise<FuturesPremiumIndex | FuturesPremiumIndex[]> {
        return this.getJson<FuturesPremiumIndex | FuturesPremiumIndex[]>("/fapi/v1/premiumIndex", { symbol });
    }

    async openInterest(symbol: string): Promise<FuturesOpenInterestResponse> {
        return this.getJson<FuturesOpenInterestResponse>("/fapi/v1/openInterest", { symbol });
    }

    async depth(symbol: string, limit = 100): Promise<FuturesDepthResponse> {
        return this.getJson<FuturesDepthResponse>("/fapi/v1/depth", { symbol, limit });
    }

    async klines(request: KlineRequest): Promise<FuturesKlineRaw[]> {
        return this.getJson<FuturesKlineRaw[]>("/fapi/v1/klines", request);
    }

    private async getJson<T>(path: string, params: Record<string, string | number | undefined> = {}): Promise<T> {
        const url = new URL(path, this.baseUrl);
        for (const [key, value] of Object.entries(params)) {
            if (value !== undefined) url.searchParams.set(key, String(value));
        }

        const response = await this.fetchFn(url, { method: "GET" });
        if (!response.ok) {
            const body = await response.text().catch(() => "");
            const detail = body ? ` Body: ${body.slice(0, 500)}` : "";
            throw new Error(`Binance Futures request failed ${response.status} ${response.statusText}.${detail}`);
        }

        return response.json() as Promise<T>;
    }
}
