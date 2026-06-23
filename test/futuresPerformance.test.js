import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getFuturesPaperPerformance } from "../build/services/futures-performance/paperPerformance.js";
import { formatFuturesPaperPerformanceReport } from "../build/services/futures-performance/paperPerformanceFormat.js";
import { FuturesMonitorRepository } from "../build/storage/futuresRepositories.js";
import { FuturesJsonStore } from "../build/storage/jsonStore.js";

const storePath = join(tmpdir(), `futures-performance-${Date.now()}-${Math.random().toString(16).slice(2)}.json`);
const repository = new FuturesMonitorRepository(new FuturesJsonStore(storePath));

const sol = await publish(repository, makeAnalysis("SOLUSDT", "LONG", "trend continuation long", 100));
const ada = await publish(repository, makeAnalysis("ADAUSDT", "LONG", "volume breakout long", 100));
await publish(repository, makeAnalysis("DOGEUSDT", "LONG", "trend continuation long", 100));

await agePosition(storePath, sol.position.id, 16 * 60);
await agePosition(storePath, ada.position.id, 24 * 60);

await closePosition(repository, sol.position.id, "TARGET_HIT", 106, 6, 12, {
  fundingRate: 0.0001,
  reason: "target hit"
});
await closePosition(repository, ada.position.id, "STOP_HIT", 95, -5, -10, {
  fundingRate: 0.0001,
  reason: "stop hit"
});

await repository.recordAlertDelivery({
  alertKind: "POSITION_CLOSED",
  channel: "webhook",
  destination: "generic:webhook",
  status: "SENT",
  symbol: "SOLUSDT",
  relatedId: sol.position.id
});
await repository.recordAlertDelivery({
  alertKind: "POSITION_CLOSED",
  channel: "webhook",
  destination: "generic:webhook",
  status: "FAILED",
  symbol: "ADAUSDT",
  relatedId: ada.position.id,
  errorMessage: "network"
});

const report = await getFuturesPaperPerformance({}, { repository });

assert.equal(report.mode, "paper");
assert.equal(report.totals.signals, 3);
assert.equal(report.totals.positions, 3);
assert.equal(report.totals.openPositions, 1);
assert.equal(report.totals.closedPositions, 2);
assert.equal(report.totals.wins, 1);
assert.equal(report.totals.losses, 1);
assert.equal(report.totals.winRatePercent, 50);
assert.equal(report.totals.averagePnlPercent, 0.5);
assert.equal(report.totals.averageLeveragedPnlPercent, 1);
assert.equal(report.totals.totalPnlPercent, 1);
assert.equal(report.totals.totalLeveragedPnlPercent, 2);
assert.equal(report.totals.bestPnlPercent, 6);
assert.equal(report.totals.worstPnlPercent, -5);
assert.equal(report.totals.maxDrawdownPercent, -5);
assert.equal(report.bySide[0].key, "LONG");
assert.equal(report.bySide[0].trades, 2);
assert.equal(report.bySetupType.length, 2);
assert.equal(report.tradeReviews.length, 2);
assert.equal(report.falsePositiveReviews.length, 1);
assert.equal(report.funding.estimatedImpactPercent, -0.05);
assert.equal(report.funding.estimatedCostPercent, 0.05);
const solReview = report.tradeReviews.find((item) => item.positionId === sol.position.id);
const adaReview = report.tradeReviews.find((item) => item.positionId === ada.position.id);
assert.ok(solReview);
assert.ok(adaReview);
assert.equal(solReview.signalId, sol.signal.id);
assert.equal(solReview.analysisId, sol.analysis.id);
assert.equal(solReview.exitEventType, "TARGET_HIT");
assert.equal(solReview.exitReason, "target hit");
assert.equal(solReview.estimatedFundingImpactPercent, -0.02);
assert.equal(solReview.estimatedFundingCostPercent, 0.02);
assert.equal(adaReview.exitEventType, "STOP_HIT");
assert.equal(adaReview.exitReason, "stop hit");
assert.equal(adaReview.estimatedFundingImpactPercent, -0.03);
assert.equal(adaReview.estimatedFundingCostPercent, 0.03);
assert.deepEqual(report.falsePositiveReviews.map((item) => item.positionId), [ada.position.id]);
assert.deepEqual(
  report.exitReasons.map((item) => [item.eventType, item.count]),
  [["TARGET_HIT", 1], ["STOP_HIT", 1]]
);
assert.deepEqual(report.alertDeliveries, {
  total: 2,
  sent: 1,
  failed: 1,
  skipped: 0
});

const solOnly = await getFuturesPaperPerformance({ symbol: "SOLUSDT" }, { repository });
assert.equal(solOnly.totals.signals, 1);
assert.equal(solOnly.totals.closedPositions, 1);
assert.equal(solOnly.totals.totalPnlPercent, 6);
assert.equal(solOnly.alertDeliveries.total, 1);
assert.equal(solOnly.tradeReviews.length, 1);
assert.equal(solOnly.falsePositiveReviews.length, 0);
assert.equal(solOnly.funding.estimatedCostPercent, 0.02);

const markdown = formatFuturesPaperPerformanceReport(report, "markdown");
assert.ok(markdown.includes("# Binance Futures Paper Performance"));
assert.ok(markdown.includes("## Trade Reviews"));
assert.ok(markdown.includes("target hit"));

const csv = formatFuturesPaperPerformanceReport(report, "csv");
assert.ok(csv.startsWith("recordType,section,key,value"));
assert.ok(csv.includes("tradeReviews"));
assert.ok(csv.includes("falsePositiveReviews"));
assert.ok(csv.includes("TARGET_HIT"));

console.log("futuresPerformance tests passed");

async function publish(repository, analysis) {
  const saved = await repository.saveAnalysis(analysis);
  return repository.publishPaperSignal(saved, {
    side: analysis.long.side,
    minScore: 60
  });
}

async function closePosition(repository, positionId, closedBy, closePrice, pnlPercent, leveragedPnlPercent, options = {}) {
  await repository.addPositionEvent({
    positionId,
    eventType: closedBy,
    price: closePrice,
    markPrice: closePrice,
    payload: {
      pnlPercent,
      leveragedPnlPercent,
      reason: options.reason ?? closedBy,
      fundingRate: options.fundingRate ?? 0
    }
  });
  await repository.addPositionEvent({
    positionId,
    eventType: "CLOSED",
    price: closePrice,
    markPrice: closePrice,
    closePosition: true,
    payload: {
      pnlPercent,
      leveragedPnlPercent,
      closedBy,
      reason: options.reason ?? closedBy,
      fundingRate: options.fundingRate ?? 0
    }
  });
}

async function agePosition(storePath, positionId, ageMinutes) {
  const openedAt = new Date(Date.now() - ageMinutes * 60_000).toISOString();
  const store = new FuturesJsonStore(storePath);
  await store.update((current) => {
    const position = current.paperPositions.find((item) => item.id === positionId);
    if (position) {
      position.openedAt = openedAt;
      position.updatedAt = openedAt;
    }
    return current;
  });
}

function makeAnalysis(symbol, side, setupType, entryPrice) {
  const now = new Date().toISOString();
  const entryPlan = {
    entryPrice,
    entryZoneLow: entryPrice * 0.997,
    entryZoneHigh: entryPrice * 1.003,
    invalidationPrice: entryPrice * 0.96,
    estimatedLiquidationPrice: entryPrice * 0.55,
    leverage: 2,
    target1: entryPrice * 1.06,
    target2: entryPrice * 1.09,
    target3: entryPrice * 1.12,
    riskRewardToTarget1: 1.5,
    riskRewardToTarget2: 2.25,
    stopDistancePercent: 4
  };
  const long = {
    side,
    setupType,
    matched: true,
    trendAligned: true,
    momentumAligned: true,
    volumeConfirmed: true,
    breakoutConfirmed: false,
    pullbackConfirmed: false,
    derivativesConfirmed: true,
    reasons: ["trend aligned"],
    warnings: [],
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
    indicators: indicatorSnapshot(entryPrice),
    trendIndicators: indicatorSnapshot(entryPrice),
    derivatives: {
      symbol,
      lastPrice: entryPrice,
      markPrice: entryPrice,
      indexPrice: entryPrice,
      bidPrice: entryPrice - 0.01,
      askPrice: entryPrice + 0.01,
      spreadPercent: 0.02,
      markIndexDivergencePercent: 0,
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

function indicatorSnapshot(price) {
  return {
    lastClose: price,
    previousClose: price - 1,
    ema9: price + 1,
    ema21: price,
    ema50: price - 2,
    ema200: price - 10,
    rsi14: 62,
    macd: {
      macd: 1,
      signal: 0.7,
      histogram: 0.3
    },
    atr14: 2,
    volumeSma20: 1000,
    relativeVolume: 1.8,
    support: price - 4,
    resistance: price + 4,
    candles: 200
  };
}
