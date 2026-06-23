import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { monitorOpenFuturesPositions } from "../build/services/futures-monitoring/positionMonitor.js";
import { FuturesMonitorRepository } from "../build/storage/futuresRepositories.js";
import { FuturesJsonStore } from "../build/storage/jsonStore.js";

class AdvancedExitClient {
  constructor(markets) {
    this.markets = markets;
  }

  market(symbol) {
    return this.markets[symbol];
  }

  async ticker24h(symbol) {
    const market = this.market(symbol);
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
    const market = this.market(symbol);
    const now = Date.now();
    return {
      symbol,
      bidPrice: String(market.bidPrice ?? market.markPrice - 0.01),
      bidQty: "5000",
      askPrice: String(market.askPrice ?? market.markPrice + 0.01),
      askQty: "5000",
      time: market.sourceTime ?? now
    };
  }

  async premiumIndex(symbol) {
    const market = this.market(symbol);
    return {
      symbol,
      markPrice: String(market.markPrice),
      indexPrice: String(market.indexPrice ?? market.markPrice),
      lastFundingRate: String(market.fundingRate ?? 0.0001),
      nextFundingTime: Date.now() + 3600000,
      time: market.sourceTime ?? Date.now()
    };
  }

  async openInterest(symbol) {
    const market = this.market(symbol);
    return {
      symbol,
      openInterest: String(market.openInterest ?? 1000000),
      time: market.sourceTime ?? Date.now()
    };
  }

  async klines({ symbol }) {
    const market = this.market(symbol);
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

const now = Date.now();
const storePath = join(tmpdir(), `futures-advanced-exits-${now}-${Math.random().toString(16).slice(2)}.json`);
const jsonStore = new FuturesJsonStore(storePath);
const repository = new FuturesMonitorRepository(jsonStore);
const symbols = ["STALEUSDT", "TIMEUSDT", "SPREADUSDT", "VOLUMEUSDT", "OIUSDT"];

for (const symbol of symbols) {
  const analysis = await repository.saveAnalysis(makeAnalysis(symbol));
  await repository.publishPaperSignal(analysis, {
    side: "LONG",
    minScore: 60
  });
}

await jsonStore.update((store) => {
  const timedPosition = store.paperPositions.find((position) => position.symbol === "TIMEUSDT");
  assert.ok(timedPosition);
  timedPosition.openedAt = new Date(now - 120 * 60_000).toISOString();
  timedPosition.updatedAt = timedPosition.openedAt;
});

const result = await monitorOpenFuturesPositions(
  {
    maxSpreadPercent: 0.05,
    volumeDecayRelativeVolume: 0.2,
    openInterestDivergencePercent: 20,
    staleDataMaxAgeMs: 60_000,
    maxHoldMinutes: 60,
    sendAlerts: false
  },
  {
    repository,
    client: new AdvancedExitClient({
      STALEUSDT: {
        markPrice: 101,
        sourceTime: now - 10 * 60_000,
        klineCloseTime: now - 10 * 60_000
      },
      TIMEUSDT: {
        markPrice: 101,
        sourceTime: now
      },
      SPREADUSDT: {
        markPrice: 101,
        bidPrice: 99,
        askPrice: 101,
        sourceTime: now
      },
      VOLUMEUSDT: {
        markPrice: 101,
        baseVolume: 1000,
        latestVolume: 100,
        sourceTime: now
      },
      OIUSDT: {
        markPrice: 101,
        openInterest: 600000,
        sourceTime: now
      }
    })
  }
);

assert.equal(result.mode, "paper");
assert.equal(result.count, symbols.length);

const resultBySymbol = new Map(result.results.map((item) => [item.position.symbol, item]));

assert.deepEqual(eventTypes("STALEUSDT"), ["STALE_DATA"]);
assert.equal(resultBySymbol.get("STALEUSDT").closed, false);

assert.deepEqual(eventTypes("TIMEUSDT"), ["TIME_EXIT", "CLOSED"]);
assert.equal(resultBySymbol.get("TIMEUSDT").closed, true);

assert.deepEqual(eventTypes("SPREADUSDT"), ["SPREAD_WIDENED"]);
assert.equal(resultBySymbol.get("SPREADUSDT").closed, false);
assert.equal(resultBySymbol.get("SPREADUSDT").events[0].payload.maxSpreadPercent, 0.05);

assert.deepEqual(eventTypes("VOLUMEUSDT"), ["VOLUME_DECAY"]);
assert.equal(resultBySymbol.get("VOLUMEUSDT").closed, false);
assert.equal(resultBySymbol.get("VOLUMEUSDT").events[0].payload.relativeVolume, 0.1);

assert.deepEqual(eventTypes("OIUSDT"), ["OPEN_INTEREST_DIVERGENCE"]);
assert.equal(resultBySymbol.get("OIUSDT").closed, false);
assert.equal(resultBySymbol.get("OIUSDT").events[0].payload.openInterestChangePercent, -40);

const remainingOpen = await repository.listOpenPositions();
assert.deepEqual(remainingOpen.map((position) => position.symbol).sort(), ["OIUSDT", "SPREADUSDT", "STALEUSDT", "VOLUMEUSDT"]);

console.log("futuresAdvancedExits tests passed");

function eventTypes(symbol) {
  return resultBySymbol.get(symbol).events.map((event) => event.eventType);
}

function makeAnalysis(symbol) {
  const analyzedAt = new Date(now).toISOString();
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
    analyzedAt,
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
      nextFundingTime: now + 3600000,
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
