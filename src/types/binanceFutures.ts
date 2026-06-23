export type FuturesInterval = "1m" | "3m" | "5m" | "15m" | "30m" | "1h" | "2h" | "4h" | "6h" | "8h" | "12h" | "1d" | "3d" | "1w" | "1M";

export type FuturesSymbolFilter = {
    filterType: string;
    minPrice?: string;
    maxPrice?: string;
    tickSize?: string;
    minQty?: string;
    maxQty?: string;
    stepSize?: string;
    notional?: string;
    limit?: number;
};

export type FuturesExchangeSymbol = {
    symbol: string;
    pair: string;
    contractType: string;
    deliveryDate?: number;
    onboardDate?: number;
    status: string;
    baseAsset: string;
    quoteAsset: string;
    marginAsset: string;
    triggerProtect?: string;
    liquidationFee?: string;
    marketTakeBound?: string;
    filters: FuturesSymbolFilter[];
    orderTypes?: string[];
    timeInForce?: string[];
};

export type FuturesExchangeInfoResponse = {
    timezone?: string;
    serverTime?: number;
    symbols: FuturesExchangeSymbol[];
};

export type NormalizedFuturesSymbol = {
    symbol: string;
    pair: string;
    contractType: string;
    baseAsset: string;
    quoteAsset: string;
    marginAsset: string;
    status: string;
    onboardDate?: number;
    deliveryDate?: number;
    triggerProtect?: number;
    liquidationFee?: number;
    marketTakeBound?: number;
    minNotional?: number;
    tickSize?: number;
    stepSize?: number;
    minQty?: number;
    maxQty?: number;
};

export type FuturesTicker24h = {
    symbol: string;
    priceChange: string;
    priceChangePercent: string;
    weightedAvgPrice: string;
    lastPrice: string;
    lastQty?: string;
    openPrice?: string;
    highPrice?: string;
    lowPrice?: string;
    volume: string;
    quoteVolume: string;
    openTime?: number;
    closeTime?: number;
    firstId?: number;
    lastId?: number;
    count: number;
};

export type FuturesBookTicker = {
    symbol: string;
    bidPrice: string;
    bidQty: string;
    askPrice: string;
    askQty: string;
    time?: number;
};

export type FuturesPremiumIndex = {
    symbol: string;
    markPrice: string;
    indexPrice: string;
    estimatedSettlePrice?: string;
    lastFundingRate: string;
    interestRate?: string;
    nextFundingTime: number;
    time: number;
};

export type FuturesOpenInterestResponse = {
    symbol: string;
    openInterest: string;
    time: number;
};

export type FuturesDepthResponse = {
    lastUpdateId: number;
    E?: number;
    T?: number;
    bids: Array<[string, string]>;
    asks: Array<[string, string]>;
};

export type FuturesKlineRaw = [
    number,
    string,
    string,
    string,
    string,
    string,
    number,
    string,
    number,
    string,
    string,
    string
];

export type Candle = {
    openTime: number;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
    closeTime: number;
    quoteVolume: number;
    numberOfTrades: number;
    takerBuyBaseVolume: number;
    takerBuyQuoteVolume: number;
};

export type FuturesForceOrder = {
    eventType: "forceOrder";
    eventTime: number;
    symbol: string;
    side: string;
    orderType: string;
    timeInForce: string;
    originalQuantity: string;
    price: string;
    averagePrice: string;
    orderStatus: string;
    lastFilledQuantity: string;
    filledAccumulatedQuantity: string;
    tradeTime: number;
};

export type FuturesScannerConfig = {
    quoteAssets: string[];
    marginAssets: string[];
    excludeBaseAssets: string[];
    minQuoteVolume24h: number;
    minTrades24h: number;
    maxSpreadPercent: number;
    maxAbsFundingRate: number;
    maxMarkIndexDivergencePercent: number;
    minOpenInterestUsd: number;
    minOrderBookDepthUsd: number;
    maxSymbolsToAnalyze: number;
    openInterestProbeLimit: number;
};

export type FuturesScannerCandidate = NormalizedFuturesSymbol & {
    lastPrice: number;
    bidPrice: number;
    askPrice: number;
    spreadPercent: number;
    markPrice: number;
    indexPrice: number;
    markIndexDivergencePercent: number;
    fundingRate: number;
    nextFundingTime: number;
    quoteVolume24h: number;
    trades24h: number;
    priceChangePercent24h: number;
    openInterest: number;
    openInterestUsd: number;
    orderBookDepthUsd: {
        bidDepth05Percent: number;
        askDepth05Percent: number;
        bidDepth1Percent: number;
        askDepth1Percent: number;
    };
    rankScore: number;
    reasons: string[];
    warnings: string[];
};

export type FuturesScannerRejectedCounts = {
    nonPerpetual: number;
    notTrading: number;
    quoteAsset: number;
    marginAsset: number;
    excludedBaseAsset: number;
    missingTicker: number;
    missingBookTicker: number;
    missingPremiumIndex: number;
    lowVolume: number;
    lowTrades: number;
    wideSpread: number;
    extremeFunding: number;
    markIndexDivergence: number;
    missingOpenInterest: number;
    lowOpenInterest: number;
    missingDepth: number;
    lowOrderBookDepth: number;
};

export type FuturesScannerResult = {
    scannedAt: string;
    mode: "paper";
    config: FuturesScannerConfig;
    candidates: FuturesScannerCandidate[];
    rejectedCounts: FuturesScannerRejectedCounts;
};
