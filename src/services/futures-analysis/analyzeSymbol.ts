import { BinanceFuturesClient } from "../binance-futures/client.js";
import {
    calculateMarkIndexDivergencePercent,
    calculateOrderBookDepthUsd,
    calculateSpreadPercent,
    normalizeKline,
    parseRequiredNumber
} from "../binance-futures/normalizer.js";
import {
    FuturesAnalysisConfig,
    FuturesDerivativeSnapshot,
    FuturesSideAnalysis,
    FuturesSymbolAnalysisResult,
    FuturesTradeSide
} from "../../types/futuresAnalysis.js";
import { FuturesBookTicker, FuturesPremiumIndex, FuturesTicker24h } from "../../types/binanceFutures.js";
import { buildIndicatorSnapshot } from "./indicators.js";
import { buildEntryPlan } from "./riskReward.js";
import { detectSetup } from "./setupDetector.js";
import { riskLabel, scoreFuturesSetup } from "./scoringEngine.js";

type AnalyzeDependencies = {
    client?: BinanceFuturesClient;
};

export const DEFAULT_FUTURES_ANALYSIS_CONFIG: FuturesAnalysisConfig = {
    interval: "15m",
    trendInterval: "1h",
    candleLimit: 200,
    maxSpreadPercent: 0.05,
    maxAbsFundingRate: 0.001,
    maxMarkIndexDivergencePercent: 0.15,
    minOpenInterestUsd: 5_000_000,
    minRiskReward: 1.5,
    maxLeverage: 3
};

export async function analyzeFuturesSymbol(
    symbolInput: string,
    overrides: Partial<FuturesAnalysisConfig> = {},
    dependencies: AnalyzeDependencies = {}
): Promise<FuturesSymbolAnalysisResult> {
    const symbol = symbolInput.trim().toUpperCase();
    if (!symbol) throw new Error("symbol is required");

    const config = mergeAnalysisConfig(overrides);
    const client = dependencies.client ?? new BinanceFuturesClient();

    const [
        tickerRaw,
        bookTickerRaw,
        premiumIndexRaw,
        openInterest,
        depth,
        klinesRaw,
        trendKlinesRaw
    ] = await Promise.all([
        client.ticker24h(symbol),
        client.bookTicker(symbol),
        client.premiumIndex(symbol),
        client.openInterest(symbol),
        client.depth(symbol, 100),
        client.klines({ symbol, interval: config.interval, limit: config.candleLimit }),
        client.klines({ symbol, interval: config.trendInterval, limit: config.candleLimit })
    ]);

    const ticker = first(tickerRaw);
    const bookTicker = first(bookTickerRaw);
    const premiumIndex = first(premiumIndexRaw);
    const candles = klinesRaw.map(normalizeKline);
    const trendCandles = trendKlinesRaw.map(normalizeKline);
    const indicators = buildIndicatorSnapshot(candles);
    const trendIndicators = buildIndicatorSnapshot(trendCandles);
    const derivatives = buildDerivativesSnapshot(symbol, ticker, bookTicker, premiumIndex, openInterest.openInterest, depth);

    const long = analyzeSide("LONG", indicators, trendIndicators, derivatives, config);
    const short = analyzeSide("SHORT", indicators, trendIndicators, derivatives, config);

    return {
        analyzedAt: new Date().toISOString(),
        mode: "paper",
        symbol,
        interval: config.interval,
        trendInterval: config.trendInterval,
        config,
        indicators,
        trendIndicators,
        derivatives,
        long,
        short
    };
}

function analyzeSide(
    side: FuturesTradeSide,
    indicators: ReturnType<typeof buildIndicatorSnapshot>,
    trendIndicators: ReturnType<typeof buildIndicatorSnapshot>,
    derivatives: FuturesDerivativeSnapshot,
    config: FuturesAnalysisConfig
): FuturesSideAnalysis {
    const setup = detectSetup(side, indicators, trendIndicators, derivatives);
    const entryPlan = buildEntryPlan(side, indicators, derivatives.markPrice, config.maxLeverage);
    const warnings = [...setup.warnings];
    const rejectionReasons = [...setup.rejectionReasons];

    if (derivatives.spreadPercent > config.maxSpreadPercent) {
        rejectionReasons.push(`spread ${derivatives.spreadPercent.toFixed(4)}% exceeds configured maximum`);
    }
    if (Math.abs(derivatives.fundingRate) > config.maxAbsFundingRate) {
        rejectionReasons.push("funding exceeds configured maximum");
    }
    if (derivatives.markIndexDivergencePercent > config.maxMarkIndexDivergencePercent) {
        rejectionReasons.push("mark/index divergence exceeds configured maximum");
    }
    if (derivatives.openInterestUsd < config.minOpenInterestUsd) {
        rejectionReasons.push("open interest is below configured minimum");
    }
    if (entryPlan.riskRewardToTarget1 < config.minRiskReward) {
        rejectionReasons.push("risk/reward is below configured minimum");
    }
    if (entryPlan.leverage > 1) {
        warnings.push(`paper leverage recommendation is ${entryPlan.leverage}x; keep live trading disabled until validated`);
    }

    const adjustedSetup = {
        ...setup,
        matched: setup.matched && rejectionReasons.length === 0,
        warnings,
        rejectionReasons
    };
    const score = scoreFuturesSetup(adjustedSetup, indicators, derivatives, entryPlan, config.minRiskReward);

    return {
        ...adjustedSetup,
        score,
        riskLabel: riskLabel(score),
        entryPlan
    };
}

function buildDerivativesSnapshot(
    symbol: string,
    ticker: FuturesTicker24h,
    bookTicker: FuturesBookTicker,
    premiumIndex: FuturesPremiumIndex,
    openInterestRaw: string,
    depth: Parameters<typeof calculateOrderBookDepthUsd>[0]
): FuturesDerivativeSnapshot {
    const bidPrice = parseRequiredNumber(bookTicker.bidPrice);
    const askPrice = parseRequiredNumber(bookTicker.askPrice);
    const markPrice = parseRequiredNumber(premiumIndex.markPrice);
    const indexPrice = parseRequiredNumber(premiumIndex.indexPrice);
    const openInterest = parseRequiredNumber(openInterestRaw);

    return {
        symbol,
        lastPrice: parseRequiredNumber(ticker.lastPrice),
        markPrice,
        indexPrice,
        bidPrice,
        askPrice,
        spreadPercent: calculateSpreadPercent(bidPrice, askPrice),
        markIndexDivergencePercent: calculateMarkIndexDivergencePercent(markPrice, indexPrice),
        fundingRate: parseRequiredNumber(premiumIndex.lastFundingRate),
        nextFundingTime: premiumIndex.nextFundingTime,
        openInterest,
        openInterestUsd: openInterest * markPrice,
        quoteVolume24h: parseRequiredNumber(ticker.quoteVolume),
        trades24h: ticker.count ?? 0,
        priceChangePercent24h: parseRequiredNumber(ticker.priceChangePercent),
        orderBookDepthUsd: calculateOrderBookDepthUsd(depth, markPrice)
    };
}

function mergeAnalysisConfig(overrides: Partial<FuturesAnalysisConfig>): FuturesAnalysisConfig {
    return {
        ...DEFAULT_FUTURES_ANALYSIS_CONFIG,
        ...overrides,
        candleLimit: Math.max(60, Math.min(500, Math.floor(overrides.candleLimit ?? DEFAULT_FUTURES_ANALYSIS_CONFIG.candleLimit))),
        maxLeverage: Math.max(1, Math.min(5, Math.floor(overrides.maxLeverage ?? DEFAULT_FUTURES_ANALYSIS_CONFIG.maxLeverage)))
    };
}

function first<T>(value: T | T[]): T {
    return Array.isArray(value) ? value[0] : value;
}
