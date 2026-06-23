import { createHmac } from "node:crypto";
import {
    FuturesAccountBalanceRecord,
    FuturesAccountInfoResponse,
    FuturesPositionRiskRecord,
    FuturesOpenOrderRecord,
    FuturesSignedOrderResponse
} from "../../types/futuresExecution.js";

type FetchLike = (input: string | URL, init?: RequestInit) => Promise<Response>;

export type FuturesExecutionClientOptions = {
    baseUrl?: string;
    apiKey?: string;
    apiSecret?: string;
    fetchFn?: FetchLike;
    recvWindow?: number;
};

export type FuturesNewOrderRequest = {
    symbol: string;
    side: "BUY" | "SELL";
    type: "MARKET" | "STOP_MARKET" | "TAKE_PROFIT_MARKET";
    quantity?: number;
    stopPrice?: number;
    closePosition?: boolean;
    reduceOnly?: boolean;
    newOrderRespType?: "ACK" | "RESULT";
    workingType?: "MARK_PRICE" | "CONTRACT_PRICE";
    positionSide?: "BOTH" | "LONG" | "SHORT";
};

export class BinanceFuturesExecutionClient {
    private readonly baseUrl: string;
    private readonly apiKey: string;
    private readonly apiSecret: string;
    private readonly fetchFn: FetchLike;
    private readonly recvWindow?: number;

    constructor(options: FuturesExecutionClientOptions = {}) {
        this.baseUrl = options.baseUrl ?? process.env.BINANCE_FUTURES_EXECUTION_BASE_URL ?? process.env.BINANCE_FUTURES_BASE_URL ?? "https://fapi.binance.com";
        this.apiKey = options.apiKey ?? process.env.BINANCE_API_KEY ?? "";
        this.apiSecret = options.apiSecret ?? process.env.BINANCE_API_SECRET ?? "";
        this.fetchFn = options.fetchFn ?? fetch;
        this.recvWindow = options.recvWindow ?? (process.env.BINANCE_FUTURES_RECV_WINDOW ? Number(process.env.BINANCE_FUTURES_RECV_WINDOW) : undefined);
    }

    async accountInfo(): Promise<FuturesAccountInfoResponse> {
        return this.signedGet<FuturesAccountInfoResponse>("/fapi/v3/account");
    }

    async balance(): Promise<FuturesAccountBalanceRecord[]> {
        return this.signedGet<FuturesAccountBalanceRecord[]>("/fapi/v3/balance");
    }

    async positionRisk(symbol?: string): Promise<FuturesPositionRiskRecord[]> {
        return this.signedGet<FuturesPositionRiskRecord[]>("/fapi/v3/positionRisk", symbol ? { symbol } : {});
    }

    async openOrders(symbol?: string): Promise<FuturesOpenOrderRecord[]> {
        return this.signedGet<FuturesOpenOrderRecord[]>("/fapi/v1/openOrders", symbol ? { symbol } : {});
    }

    async changeMarginType(symbol: string, marginType: "ISOLATED" | "CROSSED"): Promise<Record<string, unknown>> {
        return this.signedPost<Record<string, unknown>>("/fapi/v1/marginType", { symbol, marginType });
    }

    async changeLeverage(symbol: string, leverage: number): Promise<Record<string, unknown>> {
        return this.signedPost<Record<string, unknown>>("/fapi/v1/leverage", { symbol, leverage });
    }

    async changePositionMode(dualSidePosition: boolean): Promise<Record<string, unknown>> {
        return this.signedPost<Record<string, unknown>>("/fapi/v1/positionSide/dual", { dualSidePosition });
    }

    async newOrder(request: FuturesNewOrderRequest): Promise<FuturesSignedOrderResponse> {
        return this.signedPost<FuturesSignedOrderResponse>("/fapi/v1/order", request);
    }

    async cancelOrder(symbol: string, orderId: number): Promise<FuturesSignedOrderResponse> {
        return this.signedDelete<FuturesSignedOrderResponse>("/fapi/v1/order", { symbol, orderId });
    }

    private async signedGet<T>(path: string, params: Record<string, string | number | boolean | undefined> = {}): Promise<T> {
        return this.signedRequest<T>("GET", path, params);
    }

    private async signedPost<T>(path: string, params: Record<string, string | number | boolean | undefined> = {}): Promise<T> {
        return this.signedRequest<T>("POST", path, params);
    }

    private async signedDelete<T>(path: string, params: Record<string, string | number | boolean | undefined> = {}): Promise<T> {
        return this.signedRequest<T>("DELETE", path, params);
    }

    private async signedRequest<T>(
        method: "GET" | "POST" | "DELETE",
        path: string,
        params: Record<string, string | number | boolean | undefined> = {}
    ): Promise<T> {
        this.ensureCredentials();

        const signedParams: Record<string, string | number | boolean> = {};
        for (const [key, value] of Object.entries(params)) {
            if (value !== undefined) signedParams[key] = value;
        }
        signedParams.timestamp = Date.now();
        if (this.recvWindow !== undefined) signedParams.recvWindow = this.recvWindow;

        const queryString = buildQueryString(signedParams);
        const signature = createHmac("sha256", this.apiSecret).update(queryString).digest("hex");
        const url = new URL(path, this.baseUrl);
        url.search = `${queryString}&signature=${signature}`;

        const response = await this.fetchFn(url, {
            method,
            headers: {
                "X-MBX-APIKEY": this.apiKey
            }
        });

        if (!response.ok) {
            const body = await response.text().catch(() => "");
            const detail = body ? ` Body: ${body.slice(0, 500)}` : "";
            throw new Error(`Binance Futures signed request failed ${response.status} ${response.statusText}.${detail}`);
        }

        return response.json() as Promise<T>;
    }

    private ensureCredentials(): void {
        if (!this.apiKey || !this.apiSecret) {
            throw new Error("Binance API key and secret are required for futures execution");
        }
    }
}

function buildQueryString(params: Record<string, string | number | boolean>): string {
    return Object.keys(params)
        .sort((left, right) => left.localeCompare(right))
        .map((key) => `${encodeURIComponent(key)}=${encodeURIComponent(String(params[key]))}`)
        .join("&");
}
