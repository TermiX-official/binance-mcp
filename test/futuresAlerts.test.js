import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dispatchFuturesAlert, getConfiguredDestinations } from "../build/services/alerts/futuresAlertService.js";
import { formatEntrySignalAlert, formatTestAlert } from "../build/services/alerts/futuresAlertFormatter.js";
import { monitorOpenFuturesPositions } from "../build/services/futures-monitoring/positionMonitor.js";
import { FuturesMonitorRepository } from "../build/storage/futuresRepositories.js";
import { FuturesJsonStore } from "../build/storage/jsonStore.js";

class MockMonitorClient {
  constructor(market) {
    this.market = market;
  }

  async ticker24h(symbol) {
    const now = Date.now();
    return {
      symbol,
      priceChange: "1",
      priceChangePercent: "1",
      weightedAvgPrice: String(this.market.markPrice),
      lastPrice: String(this.market.markPrice),
      volume: "100000",
      quoteVolume: "100000000",
      closeTime: this.market.sourceTime ?? now,
      count: 100000
    };
  }

  async bookTicker(symbol) {
    const now = Date.now();
    return {
      symbol,
      bidPrice: String(this.market.markPrice - 0.01),
      bidQty: "5000",
      askPrice: String(this.market.markPrice + 0.01),
      askQty: "5000",
      time: this.market.sourceTime ?? now
    };
  }

  async premiumIndex(symbol) {
    return {
      symbol,
      markPrice: String(this.market.markPrice),
      indexPrice: String(this.market.markPrice),
      lastFundingRate: String(this.market.fundingRate),
      nextFundingTime: Date.now() + 3600000,
      time: this.market.sourceTime ?? Date.now()
    };
  }

  async openInterest(symbol) {
    return {
      symbol,
      openInterest: String(this.market.openInterest ?? 1000000),
      time: this.market.sourceTime ?? Date.now()
    };
  }

  async klines({ symbol }) {
    const closeTime = this.market.klineCloseTime ?? this.market.sourceTime ?? Date.now();
    const baseVolume = this.market.baseVolume ?? 1000;
    const latestVolume = this.market.latestVolume ?? baseVolume;
    return Array.from({ length: 21 }, (_, index) => makeKline({
      index,
      volume: index === 20 ? latestVolume : baseVolume,
      closeTime: closeTime - ((20 - index) * 300000),
      price: this.market.markPrice
    }));
  }
}

const storePath = join(tmpdir(), `futures-alerts-${Date.now()}-${Math.random().toString(16).slice(2)}.json`);
const repository = new FuturesMonitorRepository(new FuturesJsonStore(storePath));
const calls = [];
const fetchFn = async (url, init) => {
  calls.push({ url: String(url), init });
  return {
    ok: true,
    status: 200,
    statusText: "OK",
    json: async () => ({ ok: true }),
    text: async () => "ok"
  };
};

const destinations = getConfiguredDestinations({
  TELEGRAM_BOT_TOKEN: "token",
  TELEGRAM_CHAT_ID: "chat",
  DISCORD_WEBHOOK_URL: "https://discord.example/webhook",
  FUTURES_ALERT_WEBHOOK_URL: "https://alerts.example/futures"
});

assert.equal(destinations.length, 3);

const deliveries = await dispatchFuturesAlert(
  formatTestAlert("hello futures"),
  "test-alert",
  {
    repository,
    destinations,
    fetchFn
  }
);

assert.equal(deliveries.length, 3);
assert.equal(calls.length, 3);
assert.ok(JSON.parse(calls[0].init.body).text.includes("hello futures"));
assert.ok(JSON.parse(calls[1].init.body).content.includes("hello futures"));
assert.equal(JSON.parse(calls[2].init.body).kind, "TEST");

let recorded = await repository.listAlertDeliveries();
assert.equal(recorded.length, 3);
assert.ok(recorded.every((delivery) => delivery.status === "SENT"));

const analysis = await repository.saveAnalysis(makeAnalysis("SOLUSDT"));
const published = await repository.publishPaperSignal(analysis, {
  side: "LONG",
  minScore: 60
});
const entryDeliveries = await dispatchFuturesAlert(
  formatEntrySignalAlert(published.signal, published.position),
  published.signal.id,
  {
    repository,
    destinations: [destinations[2]],
    fetchFn
  }
);
assert.equal(entryDeliveries.length, 1);
recorded = await repository.listAlertDeliveries("SOLUSDT");
assert.equal(recorded.length, 1);
assert.equal(recorded[0].alertKind, "ENTRY_SIGNAL");

const monitorResult = await monitorOpenFuturesPositions(
  {
    symbol: "SOLUSDT",
    closeOnTarget: true
  },
  {
    repository,
    client: new MockMonitorClient({ markPrice: 107, fundingRate: 0.0001 }),
    alertOptions: {
      destinations: [destinations[2]],
      fetchFn
    }
  }
);
assert.equal(monitorResult.results[0].closed, true);
recorded = await repository.listAlertDeliveries("SOLUSDT");
assert.equal(recorded.length, 3);
assert.deepEqual(recorded.slice(-2).map((delivery) => delivery.alertKind), ["POSITION_EVENT", "POSITION_CLOSED"]);

console.log("futuresAlerts tests passed");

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
