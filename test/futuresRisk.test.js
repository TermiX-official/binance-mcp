import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { closeFuturesPaperPosition } from "../build/services/futures-risk/manualClose.js";
import { getFuturesRiskSummary } from "../build/services/futures-risk/riskSummary.js";
import { FuturesMonitorRepository } from "../build/storage/futuresRepositories.js";
import { FuturesJsonStore } from "../build/storage/jsonStore.js";

const storePath = join(tmpdir(), `futures-risk-${Date.now()}-${Math.random().toString(16).slice(2)}.json`);
const repository = new FuturesMonitorRepository(new FuturesJsonStore(storePath));

const sol = await publish(repository, makeAnalysis("SOLUSDT", 100), "LONG");
const ada = await publish(repository, makeAnalysis("ADAUSDT", 100), "SHORT");
const xrp = await publish(repository, makeAnalysis("XRPUSDT", 100), "LONG");

await repository.addPositionEvent({
  positionId: sol.position.id,
  eventType: "HELD",
  price: 103,
  markPrice: 103,
  payload: {
    pnlPercent: 3,
    leveragedPnlPercent: 6,
    reason: "held"
  }
});
await repository.addPositionEvent({
  positionId: ada.position.id,
  eventType: "HELD",
  price: 97,
  markPrice: 97,
  payload: {
    pnlPercent: 3,
    leveragedPnlPercent: 6,
    reason: "held"
  }
});

const closed = await closeFuturesPaperPosition(
  {
    positionId: xrp.position.id,
    reason: "manual risk reduction",
    price: 95,
    markPrice: 95,
    sendAlerts: false
  },
  { repository }
);

assert.equal(closed.status, "closed");
assert.equal(closed.position.status, "CLOSED");
assert.equal(closed.event.eventType, "CLOSED");
assert.equal(closed.event.payload.closedBy, "MANUAL");
assert.equal(closed.event.payload.pnlPercent, -5);
assert.equal(closed.event.payload.leveragedPnlPercent, -10);

await assert.rejects(
  () => closeFuturesPaperPosition(
    {
      positionId: xrp.position.id,
      reason: "second close",
      price: 94,
      markPrice: 94,
      sendAlerts: false
    },
    { repository }
  ),
  /already closed/
);

const summary = await getFuturesRiskSummary({}, { repository });

assert.equal(summary.mode, "paper");
assert.equal(summary.totals.openPositions, 2);
assert.equal(summary.totals.openLongs, 1);
assert.equal(summary.totals.openShorts, 1);
assert.equal(summary.totals.entryExposure, 200);
assert.equal(summary.totals.leveragedExposure, 400);
assert.equal(summary.totals.averageLeverage, 2);
assert.equal(summary.totals.estimatedOpenPnlPercent, 6);
assert.equal(summary.totals.estimatedOpenLeveragedPnlPercent, 12);
assert.equal(summary.positions.length, 2);
assert.equal(summary.positions.find((position) => position.symbol === "SOLUSDT").lastEventType, "HELD");
assert.equal(summary.positions.find((position) => position.symbol === "ADAUSDT").side, "SHORT");
assert.equal(summary.closestToStop.length, 2);
assert.equal(summary.closestToLiquidation.length, 2);

const solOnly = await getFuturesRiskSummary({ symbol: "SOLUSDT" }, { repository });
assert.equal(solOnly.totals.openPositions, 1);
assert.equal(solOnly.positions[0].symbol, "SOLUSDT");

console.log("futuresRisk tests passed");

async function publish(repository, analysis, side) {
  const saved = await repository.saveAnalysis(analysis);
  return repository.publishPaperSignal(saved, {
    side,
    minScore: 60
  });
}

function makeAnalysis(symbol, entryPrice) {
  const now = new Date().toISOString();
  const longPlan = entryPlan(entryPrice, "LONG");
  const shortPlan = entryPlan(entryPrice, "SHORT");
  const long = sideAnalysis("LONG", "trend continuation long", longPlan);
  const short = sideAnalysis("SHORT", "trend continuation short", shortPlan);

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
    short
  };
}

function sideAnalysis(side, setupType, entryPlan) {
  return {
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
}

function entryPlan(entryPrice, side) {
  const isLong = side === "LONG";
  return {
    entryPrice,
    entryZoneLow: entryPrice * 0.997,
    entryZoneHigh: entryPrice * 1.003,
    invalidationPrice: isLong ? entryPrice * 0.96 : entryPrice * 1.04,
    estimatedLiquidationPrice: isLong ? entryPrice * 0.55 : entryPrice * 1.45,
    leverage: 2,
    target1: isLong ? entryPrice * 1.06 : entryPrice * 0.94,
    target2: isLong ? entryPrice * 1.09 : entryPrice * 0.91,
    target3: isLong ? entryPrice * 1.12 : entryPrice * 0.88,
    riskRewardToTarget1: 1.5,
    riskRewardToTarget2: 2.25,
    stopDistancePercent: 4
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
