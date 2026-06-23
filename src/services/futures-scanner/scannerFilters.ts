import {
    FuturesScannerCandidate,
    FuturesScannerConfig,
    FuturesScannerRejectedCounts
} from "../../types/binanceFutures.js";

export const DEFAULT_FUTURES_SCANNER_CONFIG: FuturesScannerConfig = {
    quoteAssets: ["USDT"],
    marginAssets: ["USDT"],
    excludeBaseAssets: [
        "BTC",
        "ETH",
        "BNB",
        "USDC",
        "FDUSD",
        "TUSD",
        "DAI",
        "USDP",
        "EUR",
        "TRY",
        "BRL"
    ],
    minQuoteVolume24h: 25_000_000,
    minTrades24h: 25_000,
    maxSpreadPercent: 0.05,
    maxAbsFundingRate: 0.001,
    maxMarkIndexDivergencePercent: 0.15,
    minOpenInterestUsd: 5_000_000,
    minOrderBookDepthUsd: 250_000,
    maxSymbolsToAnalyze: 25,
    openInterestProbeLimit: 120
};

export function createRejectedCounts(): FuturesScannerRejectedCounts {
    return {
        nonPerpetual: 0,
        notTrading: 0,
        quoteAsset: 0,
        marginAsset: 0,
        excludedBaseAsset: 0,
        missingTicker: 0,
        missingBookTicker: 0,
        missingPremiumIndex: 0,
        lowVolume: 0,
        lowTrades: 0,
        wideSpread: 0,
        extremeFunding: 0,
        markIndexDivergence: 0,
        missingOpenInterest: 0,
        lowOpenInterest: 0,
        missingDepth: 0,
        lowOrderBookDepth: 0
    };
}

export function mergeFuturesScannerConfig(overrides: Partial<FuturesScannerConfig> = {}): FuturesScannerConfig {
    return {
        ...DEFAULT_FUTURES_SCANNER_CONFIG,
        ...overrides,
        quoteAssets: normalizeAssetList(overrides.quoteAssets ?? DEFAULT_FUTURES_SCANNER_CONFIG.quoteAssets),
        marginAssets: normalizeAssetList(overrides.marginAssets ?? DEFAULT_FUTURES_SCANNER_CONFIG.marginAssets),
        excludeBaseAssets: normalizeAssetList(overrides.excludeBaseAssets ?? DEFAULT_FUTURES_SCANNER_CONFIG.excludeBaseAssets),
        maxSymbolsToAnalyze: Math.max(1, Math.floor(overrides.maxSymbolsToAnalyze ?? DEFAULT_FUTURES_SCANNER_CONFIG.maxSymbolsToAnalyze)),
        openInterestProbeLimit: Math.max(1, Math.floor(overrides.openInterestProbeLimit ?? DEFAULT_FUTURES_SCANNER_CONFIG.openInterestProbeLimit))
    };
}

export function normalizeAssetList(values: string[]): string[] {
    return [...new Set(values.map((value) => value.trim().toUpperCase()).filter(Boolean))];
}

export function applyOpenInterestFilter(
    candidate: FuturesScannerCandidate,
    config: FuturesScannerConfig,
    rejectedCounts: FuturesScannerRejectedCounts
): boolean {
    if (!Number.isFinite(candidate.openInterest) || candidate.openInterest <= 0) {
        rejectedCounts.missingOpenInterest += 1;
        return false;
    }

    if (candidate.openInterestUsd < config.minOpenInterestUsd) {
        rejectedCounts.lowOpenInterest += 1;
        return false;
    }

    return true;
}

export function applyOrderBookDepthFilter(
    candidate: FuturesScannerCandidate,
    config: FuturesScannerConfig,
    rejectedCounts: FuturesScannerRejectedCounts
): boolean {
    const minimumSideDepth = Math.min(
        candidate.orderBookDepthUsd.bidDepth05Percent,
        candidate.orderBookDepthUsd.askDepth05Percent
    );

    if (minimumSideDepth < config.minOrderBookDepthUsd) {
        rejectedCounts.lowOrderBookDepth += 1;
        return false;
    }

    return true;
}

export function rankCandidate(candidate: Omit<FuturesScannerCandidate, "rankScore">): number {
    const volumeScore = clamp(Math.log10(Math.max(candidate.quoteVolume24h, 1)) * 8, 0, 80);
    const tradeScore = clamp(Math.log10(Math.max(candidate.trades24h, 1)) * 4, 0, 25);
    const openInterestScore = clamp(Math.log10(Math.max(candidate.openInterestUsd, 1)) * 5, 0, 45);
    const depthScore = clamp(Math.log10(Math.max(Math.min(
        candidate.orderBookDepthUsd.bidDepth05Percent,
        candidate.orderBookDepthUsd.askDepth05Percent
    ), 1)) * 3, 0, 25);
    const spreadPenalty = clamp(candidate.spreadPercent * 600, 0, 35);
    const fundingPenalty = clamp(Math.abs(candidate.fundingRate) * 10_000, 0, 30);
    const divergencePenalty = clamp(candidate.markIndexDivergencePercent * 120, 0, 30);

    return round(Math.max(0, volumeScore + tradeScore + openInterestScore + depthScore - spreadPenalty - fundingPenalty - divergencePenalty), 4);
}

export function buildCandidateReasons(candidate: FuturesScannerCandidate): string[] {
    const reasons = [
        `24h quote volume $${formatCompact(candidate.quoteVolume24h)}`,
        `${candidate.trades24h.toLocaleString()} trades in 24h`,
        `open interest about $${formatCompact(candidate.openInterestUsd)}`,
        `0.5% book depth about $${formatCompact(Math.min(candidate.orderBookDepthUsd.bidDepth05Percent, candidate.orderBookDepthUsd.askDepth05Percent))} per side`,
        `spread ${candidate.spreadPercent.toFixed(4)}%`
    ];

    if (candidate.priceChangePercent24h > 0) {
        reasons.push(`24h price change +${candidate.priceChangePercent24h.toFixed(2)}%`);
    } else if (candidate.priceChangePercent24h < 0) {
        reasons.push(`24h price change ${candidate.priceChangePercent24h.toFixed(2)}%`);
    }

    return reasons;
}

export function buildCandidateWarnings(candidate: FuturesScannerCandidate): string[] {
    const warnings: string[] = [];
    if (Math.abs(candidate.fundingRate) >= 0.0005) {
        warnings.push(`funding is elevated at ${(candidate.fundingRate * 100).toFixed(4)}%`);
    }
    if (candidate.markIndexDivergencePercent >= 0.08) {
        warnings.push(`mark/index divergence is ${candidate.markIndexDivergencePercent.toFixed(4)}%`);
    }
    if (candidate.spreadPercent >= 0.03) {
        warnings.push(`spread is near the configured limit at ${candidate.spreadPercent.toFixed(4)}%`);
    }
    return warnings;
}

function normalizeNumber(value: number): number {
    return Number.isFinite(value) ? value : 0;
}

function clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, normalizeNumber(value)));
}

function round(value: number, decimals: number): number {
    const factor = 10 ** decimals;
    return Math.round(value * factor) / factor;
}

function formatCompact(value: number): string {
    return Intl.NumberFormat("en", {
        notation: "compact",
        maximumFractionDigits: 2
    }).format(value);
}
