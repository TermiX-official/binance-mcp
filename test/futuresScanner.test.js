import assert from "node:assert/strict";
import { scanFuturesAltcoins } from "../build/services/futures-scanner/futuresScanner.js";
import {
  calculateMarkIndexDivergencePercent,
  calculateSpreadPercent
} from "../build/services/binance-futures/normalizer.js";

class MockFuturesClient {
  async exchangeInfo() {
    return {
      symbols: [
        symbolInfo("SOLUSDT", "SOL"),
        symbolInfo("THINUSDT", "THIN"),
        symbolInfo("WIDEUSDT", "WIDE"),
        symbolInfo("ETHUSDT", "ETH"),
        { ...symbolInfo("OLDUSDT", "OLD"), contractType: "CURRENT_QUARTER" }
      ]
    };
  }

  async ticker24h() {
    return [
      ticker("SOLUSDT", "130000000", 125000, "4.2", "164"),
      ticker("THINUSDT", "100000", 500, "1.1", "0.3"),
      ticker("WIDEUSDT", "90000000", 80000, "-2.1", "4"),
      ticker("ETHUSDT", "500000000", 300000, "2.2", "3500"),
      ticker("OLDUSDT", "70000000", 70000, "1.5", "2")
    ];
  }

  async bookTicker() {
    return [
      book("SOLUSDT", "163.99", "164.01"),
      book("THINUSDT", "0.299", "0.301"),
      book("WIDEUSDT", "3.8", "4.2"),
      book("ETHUSDT", "3499", "3501"),
      book("OLDUSDT", "1.99", "2.01")
    ];
  }

  async premiumIndex() {
    return [
      premium("SOLUSDT", "164", "163.95", "0.0001"),
      premium("THINUSDT", "0.3", "0.3", "0.0001"),
      premium("WIDEUSDT", "4", "4", "0.0001"),
      premium("ETHUSDT", "3500", "3500", "0.0001"),
      premium("OLDUSDT", "2", "2", "0.0001")
    ];
  }

  async openInterest(symbol) {
    if (symbol === "SOLUSDT") {
      return { symbol, openInterest: "800000", time: Date.now() };
    }
    return { symbol, openInterest: "100", time: Date.now() };
  }

  async depth(symbol) {
    if (symbol === "SOLUSDT") {
      return {
        lastUpdateId: 1,
        bids: [["163.50", "2000"], ["163.20", "2000"], ["162.00", "2000"]],
        asks: [["164.50", "2000"], ["164.80", "2000"], ["166.00", "2000"]]
      };
    }

    return {
      lastUpdateId: 1,
      bids: [["1", "10"]],
      asks: [["1.01", "10"]]
    };
  }
}

const result = await scanFuturesAltcoins(
  {
    minQuoteVolume24h: 1_000_000,
    minTrades24h: 1_000,
    maxSpreadPercent: 0.1,
    minOpenInterestUsd: 5_000_000,
    minOrderBookDepthUsd: 250_000,
    maxSymbolsToAnalyze: 10,
    openInterestProbeLimit: 10
  },
  { client: new MockFuturesClient() }
);

assert.equal(result.mode, "paper");
assert.equal(result.candidates.length, 1);
assert.equal(result.candidates[0].symbol, "SOLUSDT");
assert.equal(result.candidates[0].quoteAsset, "USDT");
assert.equal(result.candidates[0].contractType, "PERPETUAL");
assert.ok(result.candidates[0].openInterestUsd > 100_000_000);
assert.ok(result.candidates[0].orderBookDepthUsd.bidDepth05Percent > 250_000);
assert.ok(result.candidates[0].orderBookDepthUsd.askDepth05Percent > 250_000);
assert.ok(result.candidates[0].rankScore > 0);
assert.ok(result.candidates[0].reasons.length > 0);
assert.equal(result.rejectedCounts.excludedBaseAsset, 1);
assert.equal(result.rejectedCounts.nonPerpetual, 1);
assert.equal(result.rejectedCounts.lowVolume, 1);
assert.equal(result.rejectedCounts.wideSpread, 1);

assert.equal(calculateSpreadPercent(99, 101), 2);
assert.ok(calculateMarkIndexDivergencePercent(101, 100) > 0.99);

console.log("futuresScanner tests passed");

function symbolInfo(symbol, baseAsset) {
  return {
    symbol,
    pair: symbol,
    contractType: "PERPETUAL",
    deliveryDate: 4133404800000,
    onboardDate: 1598252400000,
    status: "TRADING",
    baseAsset,
    quoteAsset: "USDT",
    marginAsset: "USDT",
    triggerProtect: "0.15",
    liquidationFee: "0.010000",
    marketTakeBound: "0.30",
    filters: [
      { filterType: "PRICE_FILTER", minPrice: "0.0001", maxPrice: "100000", tickSize: "0.0001" },
      { filterType: "LOT_SIZE", minQty: "0.1", maxQty: "100000", stepSize: "0.1" },
      { filterType: "MARKET_LOT_SIZE", minQty: "0.1", maxQty: "100000", stepSize: "0.1" },
      { filterType: "MIN_NOTIONAL", notional: "5" }
    ]
  };
}

function ticker(symbol, quoteVolume, count, priceChangePercent, lastPrice) {
  return {
    symbol,
    priceChange: "1",
    priceChangePercent,
    weightedAvgPrice: lastPrice,
    lastPrice,
    volume: "100000",
    quoteVolume,
    count
  };
}

function book(symbol, bidPrice, askPrice) {
  return {
    symbol,
    bidPrice,
    bidQty: "1000",
    askPrice,
    askQty: "1000"
  };
}

function premium(symbol, markPrice, indexPrice, lastFundingRate) {
  return {
    symbol,
    markPrice,
    indexPrice,
    lastFundingRate,
    nextFundingTime: Date.now() + 3600000,
    time: Date.now()
  };
}
