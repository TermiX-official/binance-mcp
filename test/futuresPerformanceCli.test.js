import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildFuturesPaperPerformanceOutput, parseArgs, resolveReportOptions } from "../build/futuresPaperPerformanceCli.js";
import { FuturesMonitorRepository } from "../build/storage/futuresRepositories.js";
import { FuturesJsonStore } from "../build/storage/jsonStore.js";

const storePath = join(tmpdir(), `futures-performance-cli-${Date.now()}-${Math.random().toString(16).slice(2)}.json`);
const repository = new FuturesMonitorRepository(new FuturesJsonStore(storePath));

const parsed = parseArgs(["--symbol", "solusdt", "--window-hours", "12", "--format", "csv"]);
assert.equal(parsed.symbol, "SOLUSDT");
assert.equal(parsed.windowHours, 12);
assert.equal(parsed.format, "csv");

const resolved = resolveReportOptions(
    {
        symbol: "solusdt",
        windowHours: 12
    },
    () => Date.parse("2026-06-09T17:00:00Z")
);
assert.equal(resolved.symbol, "SOLUSDT");
assert.equal(resolved.startTime, "2026-06-09T05:00:00.000Z");
assert.equal(resolved.endTime, "2026-06-09T17:00:00.000Z");

const analysis = await repository.saveAnalysis(makeAnalysis("SOLUSDT"));
const published = await repository.publishPaperSignal(analysis, {
    side: "LONG",
    minScore: 60
});
await closePosition(repository, published.position.id, "TARGET_HIT", 106);

const output = await buildFuturesPaperPerformanceOutput(
    {
        symbol: "SOLUSDT",
        windowHours: 1,
        format: "markdown"
    },
    { repository }
);

assert.ok(output.includes("# Binance Futures Paper Performance"));
assert.ok(output.includes("## Trade Reviews"));
assert.ok(output.includes("TARGET_HIT"));
assert.ok(output.includes("SOLUSDT"));

console.log("futuresPerformanceCli tests passed");

function makeAnalysis(symbol) {
    const now = new Date().toISOString();
    const entryPlan = {
        entryPrice: 100,
        entryZoneLow: 99.7,
        entryZoneHigh: 100.3,
        invalidationPrice: 96,
        estimatedLiquidationPrice: 55,
        leverage: 2,
        target1: 106,
        target2: 109,
        target3: 112,
        riskRewardToTarget1: 1.5,
        riskRewardToTarget2: 2.25,
        stopDistancePercent: 4
    };
    const long = {
        side: "LONG",
        setupType: "trend continuation long",
        matched: true,
        trendAligned: true,
        momentumAligned: true,
        volumeConfirmed: true,
        breakoutConfirmed: false,
        pullbackConfirmed: false,
        derivativesConfirmed: true,
        reasons: ["trend aligned", "volume confirmed"],
        warnings: ["paper mode only"],
        rejectionReasons: [],
        score: 76,
        riskLabel: "strong watch",
        entryPlan
    };

    return {
        analyzedAt: now,
        mode: "paper",
        symbol,
        interval: "15m",
        trendInterval: "1h",
        config: {
            interval: "15m",
            trendInterval: "1h",
            candleLimit: 200,
            maxSpreadPercent: 0.05,
            maxAbsFundingRate: 0.001,
            maxMarkIndexDivergencePercent: 0.15,
            minOpenInterestUsd: 5000000,
            minRiskReward: 1.5,
            maxLeverage: 3
        },
        indicators: indicatorSnapshot(),
        trendIndicators: indicatorSnapshot(),
        derivatives: {
            symbol,
            lastPrice: 100,
            markPrice: 100,
            indexPrice: 99.98,
            bidPrice: 99.99,
            askPrice: 100.01,
            spreadPercent: 0.02,
            markIndexDivergencePercent: 0.02,
            fundingRate: 0.0001,
            nextFundingTime: Date.now() + 3600000,
            openInterest: 1000000,
            openInterestUsd: 100000000,
            quoteVolume24h: 90000000,
            trades24h: 120000,
            priceChangePercent24h: 4.5,
            orderBookDepthUsd: {
                bidDepth05Percent: 700000,
                askDepth05Percent: 720000,
                bidDepth1Percent: 1100000,
                askDepth1Percent: 1150000
            }
        },
        long,
        short: {
            ...long,
            side: "SHORT",
            setupType: "no short setup",
            matched: false,
            rejectionReasons: ["trend alignment is weak"],
            score: 20,
            riskLabel: "reject"
        }
    };
}

async function closePosition(repositoryInstance, positionId, closedBy, closePrice) {
    await repositoryInstance.addPositionEvent({
        positionId,
        eventType: closedBy,
        price: closePrice,
        markPrice: closePrice,
        payload: {
            pnlPercent: 6,
            leveragedPnlPercent: 12,
            reason: closedBy
        }
    });
    await repositoryInstance.addPositionEvent({
        positionId,
        eventType: "CLOSED",
        price: closePrice,
        markPrice: closePrice,
        closePosition: true,
        payload: {
            pnlPercent: 6,
            leveragedPnlPercent: 12,
            closedBy,
            reason: closedBy
        }
    });
}

function indicatorSnapshot() {
    return {
        lastClose: 100,
        previousClose: 99,
        ema9: 101,
        ema21: 100,
        ema50: 98,
        ema200: 90,
        rsi14: 62,
        macd: {
            macd: 1,
            signal: 0.7,
            histogram: 0.3
        },
        atr14: 2,
        volumeSma20: 1000,
        relativeVolume: 1.8,
        support: 96,
        resistance: 104,
        candles: 200
    };
}
