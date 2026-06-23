import { BinanceFuturesClient } from "../binance-futures/client.js";
import {
    calculateOrderBookDepthUsd,
    calculateMarkIndexDivergencePercent,
    calculateSpreadPercent,
    normalizeFuturesSymbol,
    parseRequiredNumber
} from "../binance-futures/normalizer.js";
import {
    FuturesBookTicker,
    FuturesPremiumIndex,
    FuturesScannerCandidate,
    FuturesScannerConfig,
    FuturesScannerResult,
    FuturesTicker24h,
    NormalizedFuturesSymbol
} from "../../types/binanceFutures.js";
import {
    applyOpenInterestFilter,
    applyOrderBookDepthFilter,
    buildCandidateReasons,
    buildCandidateWarnings,
    createRejectedCounts,
    mergeFuturesScannerConfig,
    rankCandidate
} from "./scannerFilters.js";

type ScannerDependencies = {
    client?: BinanceFuturesClient;
};

type InitialCandidate = Omit<FuturesScannerCandidate, "openInterest" | "openInterestUsd" | "orderBookDepthUsd" | "rankScore" | "reasons" | "warnings">;

export async function scanFuturesAltcoins(
    overrides: Partial<FuturesScannerConfig> = {},
    dependencies: ScannerDependencies = {}
): Promise<FuturesScannerResult> {
    const config = mergeFuturesScannerConfig(overrides);
    const client = dependencies.client ?? new BinanceFuturesClient();
    const rejectedCounts = createRejectedCounts();

    const [exchangeInfo, tickersRaw, bookTickersRaw, premiumIndexesRaw] = await Promise.all([
        client.exchangeInfo(),
        client.ticker24h(),
        client.bookTicker(),
        client.premiumIndex()
    ]);

    const tickers = mapBySymbol(asArray(tickersRaw));
    const bookTickers = mapBySymbol(asArray(bookTickersRaw));
    const premiumIndexes = mapBySymbol(asArray(premiumIndexesRaw));

    const initialCandidates = exchangeInfo.symbols
        .map(normalizeFuturesSymbol)
        .flatMap((symbol) => buildInitialCandidate(symbol, tickers, bookTickers, premiumIndexes, config, rejectedCounts))
        .sort((a, b) => b.quoteVolume24h - a.quoteVolume24h)
        .slice(0, config.openInterestProbeLimit);

    const withOpenInterest = await mapWithConcurrency(initialCandidates, 8, async (candidate) => {
        try {
            const [openInterest, depth] = await Promise.all([
                client.openInterest(candidate.symbol),
                client.depth(candidate.symbol, 100)
            ]);
            const openInterestValue = parseRequiredNumber(openInterest.openInterest);
            const orderBookDepthUsd = calculateOrderBookDepthUsd(depth, candidate.markPrice);
            const fullCandidate: FuturesScannerCandidate = {
                ...candidate,
                openInterest: openInterestValue,
                openInterestUsd: openInterestValue * candidate.markPrice,
                orderBookDepthUsd,
                rankScore: 0,
                reasons: [],
                warnings: []
            };

            fullCandidate.rankScore = rankCandidate(fullCandidate);
            fullCandidate.reasons = buildCandidateReasons(fullCandidate);
            fullCandidate.warnings = buildCandidateWarnings(fullCandidate);
            return fullCandidate;
        } catch {
            rejectedCounts.missingOpenInterest += 1;
            rejectedCounts.missingDepth += 1;
            return undefined;
        }
    });

    const candidates = withOpenInterest
        .filter((candidate): candidate is FuturesScannerCandidate => candidate !== undefined)
        .filter((candidate) => applyOpenInterestFilter(candidate, config, rejectedCounts))
        .filter((candidate) => applyOrderBookDepthFilter(candidate, config, rejectedCounts))
        .sort((a, b) => b.rankScore - a.rankScore)
        .slice(0, config.maxSymbolsToAnalyze);

    return {
        scannedAt: new Date().toISOString(),
        mode: "paper",
        config,
        candidates,
        rejectedCounts
    };
}

function buildInitialCandidate(
    symbol: NormalizedFuturesSymbol,
    tickers: Map<string, FuturesTicker24h>,
    bookTickers: Map<string, FuturesBookTicker>,
    premiumIndexes: Map<string, FuturesPremiumIndex>,
    config: FuturesScannerConfig,
    rejectedCounts: ReturnType<typeof createRejectedCounts>
): InitialCandidate[] {
    if (symbol.contractType !== "PERPETUAL") {
        rejectedCounts.nonPerpetual += 1;
        return [];
    }
    if (symbol.status !== "TRADING") {
        rejectedCounts.notTrading += 1;
        return [];
    }
    if (!config.quoteAssets.includes(symbol.quoteAsset.toUpperCase())) {
        rejectedCounts.quoteAsset += 1;
        return [];
    }
    if (!config.marginAssets.includes(symbol.marginAsset.toUpperCase())) {
        rejectedCounts.marginAsset += 1;
        return [];
    }
    if (config.excludeBaseAssets.includes(symbol.baseAsset.toUpperCase())) {
        rejectedCounts.excludedBaseAsset += 1;
        return [];
    }

    const ticker = tickers.get(symbol.symbol);
    if (!ticker) {
        rejectedCounts.missingTicker += 1;
        return [];
    }

    const bookTicker = bookTickers.get(symbol.symbol);
    if (!bookTicker) {
        rejectedCounts.missingBookTicker += 1;
        return [];
    }

    const premiumIndex = premiumIndexes.get(symbol.symbol);
    if (!premiumIndex) {
        rejectedCounts.missingPremiumIndex += 1;
        return [];
    }

    const quoteVolume24h = parseRequiredNumber(ticker.quoteVolume);
    if (quoteVolume24h < config.minQuoteVolume24h) {
        rejectedCounts.lowVolume += 1;
        return [];
    }

    const trades24h = ticker.count ?? 0;
    if (trades24h < config.minTrades24h) {
        rejectedCounts.lowTrades += 1;
        return [];
    }

    const bidPrice = parseRequiredNumber(bookTicker.bidPrice);
    const askPrice = parseRequiredNumber(bookTicker.askPrice);
    const spreadPercent = calculateSpreadPercent(bidPrice, askPrice);
    if (spreadPercent > config.maxSpreadPercent) {
        rejectedCounts.wideSpread += 1;
        return [];
    }

    const fundingRate = parseRequiredNumber(premiumIndex.lastFundingRate);
    if (Math.abs(fundingRate) > config.maxAbsFundingRate) {
        rejectedCounts.extremeFunding += 1;
        return [];
    }

    const markPrice = parseRequiredNumber(premiumIndex.markPrice);
    const indexPrice = parseRequiredNumber(premiumIndex.indexPrice);
    const markIndexDivergencePercent = calculateMarkIndexDivergencePercent(markPrice, indexPrice);
    if (markIndexDivergencePercent > config.maxMarkIndexDivergencePercent) {
        rejectedCounts.markIndexDivergence += 1;
        return [];
    }

    return [
        {
            ...symbol,
            lastPrice: parseRequiredNumber(ticker.lastPrice),
            bidPrice,
            askPrice,
            spreadPercent,
            markPrice,
            indexPrice,
            markIndexDivergencePercent,
            fundingRate,
            nextFundingTime: premiumIndex.nextFundingTime,
            quoteVolume24h,
            trades24h,
            priceChangePercent24h: parseRequiredNumber(ticker.priceChangePercent)
        }
    ];
}

function asArray<T>(value: T | T[]): T[] {
    return Array.isArray(value) ? value : [value];
}

function mapBySymbol<T extends { symbol: string }>(values: T[]): Map<string, T> {
    return new Map(values.map((value) => [value.symbol, value]));
}

async function mapWithConcurrency<T, R>(
    values: T[],
    concurrency: number,
    mapper: (value: T) => Promise<R>
): Promise<R[]> {
    const results: R[] = [];
    let nextIndex = 0;

    async function worker() {
        while (nextIndex < values.length) {
            const currentIndex = nextIndex;
            nextIndex += 1;
            results[currentIndex] = await mapper(values[currentIndex]);
        }
    }

    await Promise.all(Array.from({ length: Math.min(concurrency, values.length) }, worker));
    return results;
}
