import assert from "node:assert/strict";
import { analyzeFuturesSymbol } from "../build/services/futures-analysis/analyzeSymbol.js";
import { buildIndicatorSnapshot } from "../build/services/futures-analysis/indicators.js";
import { normalizeKline } from "../build/services/binance-futures/normalizer.js";

class MockAnalysisClient {
  async ticker24h(symbol) {
    return {
      symbol,
      priceChange: "8",
      priceChangePercent: "5.4",
      weightedAvgPrice: "105",
      lastPrice: "112",
      volume: "800000",
      quoteVolume: "90000000",
      count: 120000
    };
  }

  async bookTicker(symbol) {
    return {
      symbol,
      bidPrice: "111.98",
      bidQty: "5000",
      askPrice: "112.02",
      askQty: "5000"
    };
  }

  async premiumIndex(symbol) {
    return {
      symbol,
      markPrice: "112",
      indexPrice: "111.96",
      lastFundingRate: "0.0001",
      nextFundingTime: Date.now() + 2 * 60 * 60 * 1000,
      time: Date.now()
    };
  }

  async openInterest(symbol) {
    return {
      symbol,
      openInterest: "1000000",
      time: Date.now()
    };
  }

  async depth() {
    return {
      lastUpdateId: 1,
      bids: [["111.9", "4000"], ["111.7", "3000"], ["111.4", "3000"], ["110.9", "5000"]],
      asks: [["112.1", "4000"], ["112.3", "3000"], ["112.5", "3000"], ["113.1", "5000"]]
    };
  }

  async klines({ interval }) {
    return interval === "1h"
      ? makeBullishKlines({ base: 90, step: 0.11, amplitude: 1.2, breakout: true })
      : makeBullishKlines({ base: 100, step: 0.055, amplitude: 0.8, breakout: true });
  }
}

const analysis = await analyzeFuturesSymbol(
  "solusdt",
  {
    interval: "15m",
    trendInterval: "1h",
    candleLimit: 200,
    minOpenInterestUsd: 5_000_000,
    maxLeverage: 3
  },
  { client: new MockAnalysisClient() }
);

assert.equal(analysis.mode, "paper");
assert.equal(analysis.symbol, "SOLUSDT");
assert.equal(analysis.interval, "15m");
assert.ok(analysis.indicators.ema9 > analysis.indicators.ema21);
assert.ok(analysis.indicators.relativeVolume > 1.15);
assert.ok(analysis.derivatives.openInterestUsd > 100_000_000);
assert.ok(analysis.long.score > analysis.short.score);
assert.ok(analysis.long.score >= 60);
assert.equal(analysis.long.side, "LONG");
assert.ok(analysis.long.entryPlan.invalidationPrice < analysis.long.entryPlan.entryPrice);
assert.ok(analysis.long.entryPlan.target1 > analysis.long.entryPlan.entryPrice);
assert.ok(analysis.long.entryPlan.leverage >= 1);
assert.ok(analysis.long.reasons.length > 0);
assert.ok(analysis.short.rejectionReasons.length > 0);

const candles = makeBullishKlines({ base: 50, step: 0.04, amplitude: 0.5, breakout: false }).map(normalizeKline);
const indicators = buildIndicatorSnapshot(candles);
assert.ok(indicators.atr14 > 0);
assert.ok(indicators.volumeSma20 > 0);
assert.ok(indicators.resistance > indicators.support);

console.log("futuresAnalysis tests passed");

function makeBullishKlines({ base, step, amplitude, breakout }) {
  const rows = [];
  let previousClose = base;

  for (let index = 0; index < 200; index += 1) {
    const wave = Math.sin(index / 4) * amplitude;
    let close = base + index * step + wave;
    if (breakout && index === 199) {
      const priorHigh = Math.max(...rows.slice(-50).map((row) => Number(row[2])));
      close = priorHigh + 0.9;
    }

    const open = previousClose;
    const high = Math.max(open, close) + 0.18;
    const low = Math.min(open, close) - 0.18;
    const volume = index === 199 ? 2600 : 1000 + Math.sin(index / 5) * 150;
    const quoteVolume = volume * close;
    const openTime = 1700000000000 + index * 60_000;

    rows.push([
      openTime,
      open.toFixed(8),
      high.toFixed(8),
      low.toFixed(8),
      close.toFixed(8),
      volume.toFixed(8),
      openTime + 59_999,
      quoteVolume.toFixed(8),
      1000 + index,
      (volume * 0.56).toFixed(8),
      (quoteVolume * 0.56).toFixed(8),
      "0"
    ]);
    previousClose = close;
  }

  return rows;
}
