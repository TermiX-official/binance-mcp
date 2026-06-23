import {
    Candle,
    FuturesDepthResponse,
    FuturesExchangeSymbol,
    FuturesKlineRaw,
    NormalizedFuturesSymbol
} from "../../types/binanceFutures.js";

export function parseNumber(value: string | number | null | undefined): number | undefined {
    if (value === null || value === undefined || value === "") return undefined;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
}

export function parseRequiredNumber(value: string | number | null | undefined, fallback = 0): number {
    return parseNumber(value) ?? fallback;
}

export function normalizeFuturesSymbol(symbol: FuturesExchangeSymbol): NormalizedFuturesSymbol {
    const priceFilter = symbol.filters.find((filter) => filter.filterType === "PRICE_FILTER");
    const lotSize = symbol.filters.find((filter) => filter.filterType === "LOT_SIZE");
    const marketLotSize = symbol.filters.find((filter) => filter.filterType === "MARKET_LOT_SIZE");
    const minNotional = symbol.filters.find((filter) => filter.filterType === "MIN_NOTIONAL");

    return {
        symbol: symbol.symbol,
        pair: symbol.pair,
        contractType: symbol.contractType,
        baseAsset: symbol.baseAsset,
        quoteAsset: symbol.quoteAsset,
        marginAsset: symbol.marginAsset,
        status: symbol.status,
        onboardDate: symbol.onboardDate,
        deliveryDate: symbol.deliveryDate,
        triggerProtect: parseNumber(symbol.triggerProtect),
        liquidationFee: parseNumber(symbol.liquidationFee),
        marketTakeBound: parseNumber(symbol.marketTakeBound),
        minNotional: parseNumber(minNotional?.notional),
        tickSize: parseNumber(priceFilter?.tickSize),
        stepSize: parseNumber(marketLotSize?.stepSize ?? lotSize?.stepSize),
        minQty: parseNumber(marketLotSize?.minQty ?? lotSize?.minQty),
        maxQty: parseNumber(marketLotSize?.maxQty ?? lotSize?.maxQty)
    };
}

export function calculateSpreadPercent(bidPrice: number, askPrice: number): number {
    if (bidPrice <= 0 || askPrice <= 0 || askPrice < bidPrice) return Number.POSITIVE_INFINITY;
    const mid = (bidPrice + askPrice) / 2;
    return ((askPrice - bidPrice) / mid) * 100;
}

export function calculateMarkIndexDivergencePercent(markPrice: number, indexPrice: number): number {
    if (markPrice <= 0 || indexPrice <= 0) return Number.POSITIVE_INFINITY;
    return (Math.abs(markPrice - indexPrice) / indexPrice) * 100;
}

export function calculateOrderBookDepthUsd(depth: FuturesDepthResponse, referencePrice: number) {
    return {
        bidDepth05Percent: sumDepthUsd(depth.bids, referencePrice, "bid", 0.5),
        askDepth05Percent: sumDepthUsd(depth.asks, referencePrice, "ask", 0.5),
        bidDepth1Percent: sumDepthUsd(depth.bids, referencePrice, "bid", 1),
        askDepth1Percent: sumDepthUsd(depth.asks, referencePrice, "ask", 1)
    };
}

export function normalizeKline(kline: FuturesKlineRaw): Candle {
    return {
        openTime: kline[0],
        open: parseRequiredNumber(kline[1]),
        high: parseRequiredNumber(kline[2]),
        low: parseRequiredNumber(kline[3]),
        close: parseRequiredNumber(kline[4]),
        volume: parseRequiredNumber(kline[5]),
        closeTime: kline[6],
        quoteVolume: parseRequiredNumber(kline[7]),
        numberOfTrades: kline[8],
        takerBuyBaseVolume: parseRequiredNumber(kline[9]),
        takerBuyQuoteVolume: parseRequiredNumber(kline[10])
    };
}

function sumDepthUsd(
    levels: Array<[string, string]>,
    referencePrice: number,
    side: "bid" | "ask",
    percent: number
): number {
    if (referencePrice <= 0) return 0;
    const boundary = side === "bid"
        ? referencePrice * (1 - percent / 100)
        : referencePrice * (1 + percent / 100);

    return levels.reduce((total, [priceRaw, quantityRaw]) => {
        const price = parseRequiredNumber(priceRaw);
        const quantity = parseRequiredNumber(quantityRaw);
        if (side === "bid" && price < boundary) return total;
        if (side === "ask" && price > boundary) return total;
        return total + price * quantity;
    }, 0);
}
