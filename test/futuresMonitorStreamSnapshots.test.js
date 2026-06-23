import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { monitorOpenFuturesPositions } from "../build/services/futures-monitoring/positionMonitor.js";
import { FuturesMonitorRepository } from "../build/storage/futuresRepositories.js";
import { FuturesJsonStore } from "../build/storage/jsonStore.js";

class CountingRestClient {
  constructor(markets) {
    this.markets = markets;
    this.fullSnapshotCalls = [];
    this.openInterestCalls = [];
  }

  market(symbol) {
    return this.markets[symbol];
  }

  async ticker24h(symbol) {
    this.fullSnapshotCalls.push(`ticker:${symbol}`);
    const market = this.market(symbol);
    return {
      symbol,
      priceChange: "1",
      priceChangePercent: "1",
      weightedAvgPrice: String(market.markPrice),
      lastPrice: String(market.markPrice),
      volume: "100000",
      quoteVolume: "100000000",
      closeTime: Date.now(),
      count: 100000
    };
  }

  async bookTicker(symbol) {
    this.fullSnapshotCalls.push(`book:${symbol}`);
    const market = this.market(symbol);
    return {
      symbol,
      bidPrice: String(market.markPrice - 0.01),
      bidQty: "5000",
      askPrice: String(market.markPrice + 0.01),
      askQty: "5000",
      time: Date.now()
    };
  }

  async premiumIndex(symbol) {
    this.fullSnapshotCalls.push(`premium:${symbol}`);
    const market = this.market(symbol);
    return {
      symbol,
      markPrice: String(market.markPrice),
      indexPrice: String(market.markPrice),
      lastFundingRate: "0.0001",
      nextFundingTime: Date.now() + 3600000,
      time: Date.now()
    };
  }

  async openInterest(symbol) {
    this.openInterestCalls.push(symbol);
    return {
      symbol,
      openInterest: "1000000",
      time: Date.now()
    };
  }

  async klines({ symbol }) {
    this.fullSnapshotCalls.push(`klines:${symbol}`);
    const market = this.market(symbol);
    return makeKlineHistory({ price: market.markPrice, latestVolume: 1000, closeTime: Date.now() });
  }
}

class MockStreamManager {
  constructor(states, connected = true) {
    this.states = states;
    this.connected = connected;
  }

  getState(symbol) {
    return this.states[symbol.toUpperCase()];
  }

  isConnected() {
    return this.connected;
  }
}

const now = Date.now();
const freshIso = new Date(now - 500).toISOString();
const staleIso = new Date(now - 60_000).toISOString();
const storePath = join(tmpdir(), `futures-monitor-stream-${now}-${Math.random().toString(16).slice(2)}.json`);
const repository = new FuturesMonitorRepository(new FuturesJsonStore(storePath));

for (const symbol of ["STREAMUSDT", "STALEUSDT"]) {
  const analysis = await repository.saveAnalysis(makeAnalysis(symbol));
  await repository.publishPaperSignal(analysis, {
    side: "LONG",
    minScore: 60
  });
}

const client = new CountingRestClient({
  STREAMUSDT: { markPrice: 105 },
  STALEUSDT: { markPrice: 103 }
});
const streamManager = new MockStreamManager({
  STREAMUSDT: makeStreamState({
    symbol: "STREAMUSDT",
    markPrice: 101,
    timestampIso: freshIso,
    closeTime: now,
    latestVolume: 1000
  }),
  STALEUSDT: makeStreamState({
    symbol: "STALEUSDT",
    markPrice: 102,
    timestampIso: staleIso,
    closeTime: now - 60_000,
    latestVolume: 1000
  })
});

const result = await monitorOpenFuturesPositions(
  {
    sendAlerts: false,
    streamDataMaxAgeMs: 15_000
  },
  {
    repository,
    client,
    streamManager
  }
);

assert.equal(result.count, 2);
const resultBySymbol = new Map(result.results.map((item) => [item.position.symbol, item]));

assert.equal(resultBySymbol.get("STREAMUSDT").market.marketDataSource, "websocket");
assert.equal(resultBySymbol.get("STREAMUSDT").market.markPrice, 101);
assert.equal(resultBySymbol.get("STREAMUSDT").market.relativeVolume, 1);
assert.ok(resultBySymbol.get("STREAMUSDT").market.streamSnapshotAgeMs <= 15_000);

assert.equal(resultBySymbol.get("STALEUSDT").market.marketDataSource, "rest");
assert.equal(resultBySymbol.get("STALEUSDT").market.markPrice, 103);
assert.match(resultBySymbol.get("STALEUSDT").market.restFallbackReason, /stale/);

assert.deepEqual(client.openInterestCalls.sort(), ["STALEUSDT", "STREAMUSDT"]);
assert.deepEqual(
  client.fullSnapshotCalls.sort(),
  ["book:STALEUSDT", "klines:STALEUSDT", "premium:STALEUSDT", "ticker:STALEUSDT"]
);

console.log("futuresMonitorStreamSnapshots tests passed");

function makeStreamState({ symbol, markPrice, timestampIso, closeTime, latestVolume }) {
  const klineHistory = makeCandles({ closeTime, price: markPrice, latestVolume });
  const latestKline = klineHistory.at(-1);
  return {
    symbol,
    ticker: {
      symbol,
      priceChange: "1",
      priceChangePercent: "1",
      weightedAvgPrice: String(markPrice),
      lastPrice: String(markPrice),
      volume: "100000",
      quoteVolume: "100000000",
      closeTime,
      count: 100000
    },
    bookTicker: {
      symbol,
      bidPrice: String(markPrice - 0.01),
      bidQty: "5000",
      askPrice: String(markPrice + 0.01),
      askQty: "5000",
      time: closeTime
    },
    markPrice: {
      symbol,
      markPrice: String(markPrice),
      indexPrice: String(markPrice),
      lastFundingRate: "0.0001",
      nextFundingTime: Date.now() + 3600000,
      time: closeTime
    },
    klines: {
      "5m": latestKline
    },
    klineHistory: {
      "5m": klineHistory
    },
    updatedAt: timestampIso,
    lastEventTime: closeTime,
    lastStreamEventAt: {
      ticker: timestampIso,
      bookTicker: timestampIso,
      markPrice: timestampIso,
      kline_5m: timestampIso
    }
  };
}

function makeCandles({ closeTime, price, latestVolume }) {
  return Array.from({ length: 21 }, (_, index) => {
    const volume = index === 20 ? latestVolume : 1000;
    return {
      openTime: closeTime - ((21 - index) * 300000),
      open: price,
      high: price + 1,
      low: price - 1,
      close: price,
      volume,
      closeTime: closeTime - ((20 - index) * 300000),
      quoteVolume: volume * price,
      numberOfTrades: 100 + index,
      takerBuyBaseVolume: volume / 2,
      takerBuyQuoteVolume: (volume * price) / 2
    };
  });
}

function makeKlineHistory({ price, latestVolume, closeTime }) {
  return makeCandles({ closeTime, price, latestVolume }).map((candle) => [
    candle.openTime,
    String(candle.open),
    String(candle.high),
    String(candle.low),
    String(candle.close),
    String(candle.volume),
    candle.closeTime,
    String(candle.quoteVolume),
    candle.numberOfTrades,
    String(candle.takerBuyBaseVolume),
    String(candle.takerBuyQuoteVolume),
    "0"
  ]);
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
