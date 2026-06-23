import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { monitorOpenFuturesPositions } from "../build/services/futures-monitoring/positionMonitor.js";
import { FuturesMonitorRepository } from "../build/storage/futuresRepositories.js";
import { FuturesJsonStore } from "../build/storage/jsonStore.js";

class MockMonitorClient {
  constructor(markets) {
    this.markets = markets;
  }

  async ticker24h(symbol) {
    const market = this.markets[symbol];
    const now = Date.now();
    return {
      symbol,
      priceChange: "1",
      priceChangePercent: "1",
      weightedAvgPrice: String(market.markPrice),
      lastPrice: String(market.markPrice),
      volume: "100000",
      quoteVolume: "100000000",
      closeTime: market.sourceTime ?? now,
      count: 100000
    };
  }

  async bookTicker(symbol) {
    const market = this.markets[symbol];
    const now = Date.now();
    return {
      symbol,
      bidPrice: String(market.markPrice - 0.01),
      bidQty: "5000",
      askPrice: String(market.markPrice + 0.01),
      askQty: "5000",
      time: market.sourceTime ?? now
    };
  }

  async premiumIndex(symbol) {
    const market = this.markets[symbol];
    return {
      symbol,
      markPrice: String(market.markPrice),
      indexPrice: String(market.markPrice),
      lastFundingRate: String(market.fundingRate),
      nextFundingTime: Date.now() + 3600000,
      time: market.sourceTime ?? Date.now()
    };
  }

  async openInterest(symbol) {
    const market = this.markets[symbol];
    return {
      symbol,
      openInterest: String(market.openInterest ?? 1000000),
      time: market.sourceTime ?? Date.now()
    };
  }

  async klines({ symbol }) {
    const market = this.markets[symbol];
    const closeTime = market.klineCloseTime ?? market.sourceTime ?? Date.now();
    const baseVolume = market.baseVolume ?? 1000;
    const latestVolume = market.latestVolume ?? baseVolume;
    return Array.from({ length: 21 }, (_, index) => makeKline({
      index,
      volume: index === 20 ? latestVolume : baseVolume,
      closeTime: closeTime - ((20 - index) * 300000),
      price: market.markPrice
    }));
  }
}

const storePath = join(tmpdir(), `futures-monitoring-${Date.now()}-${Math.random().toString(16).slice(2)}.json`);
const repository = new FuturesMonitorRepository(new FuturesJsonStore(storePath));

for (const symbol of ["SOLUSDT", "ADAUSDT", "XRPUSDT", "DOGEUSDT"]) {
  const analysis = await repository.saveAnalysis(makeAnalysis(symbol));
  await repository.publishPaperSignal(analysis, {
    side: "LONG",
    minScore: 60
  });
}

const result = await monitorOpenFuturesPositions(
  {
    fundingWarningAbsRate: 0.0005
  },
  {
    repository,
    client: new MockMonitorClient({
      SOLUSDT: { markPrice: 101, fundingRate: 0.0001 },
      ADAUSDT: { markPrice: 107, fundingRate: 0.0001 },
      XRPUSDT: { markPrice: 95, fundingRate: 0.0001 },
      DOGEUSDT: { markPrice: 101, fundingRate: 0.001 }
    })
  }
);

assert.equal(result.mode, "paper");
assert.equal(result.count, 4);

const resultBySymbol = new Map(result.results.map((item) => [item.position.symbol, item]));

assert.equal(resultBySymbol.get("SOLUSDT").events[0].eventType, "HELD");
assert.equal(resultBySymbol.get("SOLUSDT").closed, false);

assert.deepEqual(
  resultBySymbol.get("ADAUSDT").events.map((event) => event.eventType),
  ["TARGET_HIT", "CLOSED"]
);
assert.equal(resultBySymbol.get("ADAUSDT").closed, true);

assert.deepEqual(
  resultBySymbol.get("XRPUSDT").events.map((event) => event.eventType),
  ["STOP_HIT", "CLOSED"]
);
assert.equal(resultBySymbol.get("XRPUSDT").closed, true);

assert.equal(resultBySymbol.get("DOGEUSDT").events[0].eventType, "FUNDING_WARNING");
assert.equal(resultBySymbol.get("DOGEUSDT").closed, false);

const remainingOpen = await repository.listOpenPositions();
assert.equal(remainingOpen.length, 2);
assert.deepEqual(remainingOpen.map((position) => position.symbol).sort(), ["DOGEUSDT", "SOLUSDT"]);

const adaEvents = await repository.getPositionEvents(resultBySymbol.get("ADAUSDT").position.id);
assert.equal(adaEvents.at(-1).eventType, "CLOSED");
assert.equal(adaEvents.at(-1).payload.closedBy, "TARGET_HIT");

const sparseStorePath = join(tmpdir(), `futures-monitoring-defaults-${Date.now()}-${Math.random().toString(16).slice(2)}.json`);
const sparseRepository = new FuturesMonitorRepository(new FuturesJsonStore(sparseStorePath));
const sparseAnalysis = await sparseRepository.saveAnalysis(makeAnalysis("SOLUSDT"));
await sparseRepository.publishPaperSignal(sparseAnalysis, {
  side: "LONG",
  minScore: 60
});

const sparseResult = await monitorOpenFuturesPositions(
  {
    closeOnTarget: undefined,
    closeOnMaxHold: undefined,
    volumeDecayRelativeVolume: undefined,
    openInterestDivergencePercent: undefined
  },
  {
    repository: sparseRepository,
    client: new MockMonitorClient({
      SOLUSDT: { markPrice: 107, fundingRate: 0.0001 }
    })
  }
);

assert.deepEqual(
  sparseResult.results[0].events.map((event) => event.eventType),
  ["TARGET_HIT", "CLOSED"]
);
assert.equal(sparseResult.results[0].closed, true);

console.log("futuresMonitoring tests passed");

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
      indexPrice: 100,
      bidPrice: 99.99,
      askPrice: 100.01,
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

function makeKline({ index, volume, closeTime, price }) {
  const openTime = closeTime - 299999;
  return [
    openTime,
    String(price),
    String(price + 1),
    String(price - 1),
    String(price),
    String(volume),
    closeTime,
    String(volume * price),
    100 + index,
    String(volume / 2),
    String((volume * price) / 2),
    "0"
  ];
}
