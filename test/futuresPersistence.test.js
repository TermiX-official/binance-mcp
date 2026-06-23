import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FuturesMonitorRepository } from "../build/storage/futuresRepositories.js";
import { FuturesJsonStore } from "../build/storage/jsonStore.js";

const storePath = join(tmpdir(), `futures-monitor-${Date.now()}-${Math.random().toString(16).slice(2)}.json`);
const repository = new FuturesMonitorRepository(new FuturesJsonStore(storePath));

const savedAnalysis = await repository.saveAnalysis(makeAnalysis("SOLUSDT", 76));
const published = await repository.publishPaperSignal(savedAnalysis, {
  side: "LONG",
  minScore: 60
});

assert.equal(savedAnalysis.symbol, "SOLUSDT");
assert.equal(published.signal.side, "LONG");
assert.equal(published.signal.status, "PUBLISHED");
assert.equal(published.position.status, "OPEN");
assert.equal(published.position.signalId, published.signal.id);
assert.equal(published.event.eventType, "OPENED");

const openPositions = await repository.listOpenPositions("solusdt");
assert.equal(openPositions.length, 1);
assert.equal(openPositions[0].id, published.position.id);

const signals = await repository.listSignals("SOLUSDT");
assert.equal(signals.length, 1);
assert.equal(signals[0].id, published.signal.id);

const events = await repository.getPositionEvents(published.position.id);
assert.equal(events.length, 1);
assert.equal(events[0].positionId, published.position.id);

const rawStore = JSON.parse(await readFile(storePath, "utf8"));
assert.equal(rawStore.version, 1);
assert.equal(rawStore.analyses.length, 1);
assert.equal(rawStore.entrySignals.length, 1);
assert.equal(rawStore.paperPositions.length, 1);
assert.equal(rawStore.positionEvents.length, 1);

const weakAnalysis = await repository.saveAnalysis(makeAnalysis("ADAUSDT", 42));
await assert.rejects(
  () => repository.publishPaperSignal(weakAnalysis, { side: "LONG", minScore: 60 }),
  /below minimum/
);

console.log("futuresPersistence tests passed");

function makeAnalysis(symbol, longScore) {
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

  const side = {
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
    score: longScore,
    riskLabel: longScore >= 75 ? "strong watch" : "watch only",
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
    long: side,
    short: {
      ...side,
      side: "SHORT",
      setupType: "no short setup",
      matched: false,
      rejectionReasons: ["trend alignment is weak"],
      score: 20,
      riskLabel: "reject"
    }
  };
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
