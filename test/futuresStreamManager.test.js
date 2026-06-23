import assert from "node:assert/strict";
import {
  BinanceFuturesStreamManager,
  buildFuturesStreamConnectionSpecs,
  buildFuturesStreamName,
  getFuturesStreamRoute
} from "../build/services/binance-futures/streamManager.js";

class MockWebSocket {
  constructor(url) {
    this.url = url;
    this.listeners = new Map();
    this.closed = false;
    MockWebSocket.instances.push(this);
  }

  addEventListener(type, listener) {
    const listeners = this.listeners.get(type) ?? [];
    listeners.push(listener);
    this.listeners.set(type, listeners);
  }

  close(code = 1000, reason = "closed") {
    this.closed = true;
    this.emit("close", { code, reason });
  }

  emit(type, event = {}) {
    for (const listener of this.listeners.get(type) ?? []) {
      listener(event);
    }
  }

  emitJson(payload) {
    this.emit("message", { data: JSON.stringify(payload) });
  }
}
MockWebSocket.instances = [];

class MockRestClient {
  async ticker24h(symbol) {
    return {
      symbol,
      priceChange: "2",
      priceChangePercent: "2",
      weightedAvgPrice: "111",
      lastPrice: "112",
      volume: "100000",
      quoteVolume: "11200000",
      closeTime: 1700000001000,
      count: 1000
    };
  }

  async bookTicker(symbol) {
    return {
      symbol,
      bidPrice: "111.9",
      bidQty: "1000",
      askPrice: "112.1",
      askQty: "1000",
      time: 1700000002000
    };
  }

  async premiumIndex(symbol) {
    return {
      symbol,
      markPrice: "112",
      indexPrice: "111.95",
      lastFundingRate: "0.0001",
      nextFundingTime: 1700003600000,
      time: 1700000003000
    };
  }

  async depth(symbol, limit) {
    return {
      lastUpdateId: 123,
      E: 1700000004000,
      T: 1700000004001,
      bids: [["111.8", "500"]],
      asks: [["112.2", "500"]],
      limit
    };
  }

  async klines({ symbol, interval }) {
    const closeTime = interval === "1m" ? 1700000005000 : 1700000006000;
    const price = interval === "1m" ? 112 : 113;
    return [makeRawKline({ closeTime, price, volume: interval === "1m" ? 900 : 1200 })];
  }
}

const specs = buildFuturesStreamConnectionSpecs({
  symbols: ["solusdt"],
  streams: ["ticker", "bookTicker", "markPrice", "kline_1m", "kline_5m", "depth", "forceOrder"],
  wsBaseUrl: "wss://example.test"
});

assert.equal(buildFuturesStreamName("solusdt", "kline_5m"), "solusdt@kline_5m");
assert.equal(getFuturesStreamRoute("bookTicker"), "public");
assert.equal(getFuturesStreamRoute("ticker"), "market");
assert.equal(specs.length, 2);
assert.ok(specs.find((spec) => spec.route === "market").url.includes("/market/stream?streams=solusdt@ticker"));
assert.ok(specs.find((spec) => spec.route === "market").url.includes("solusdt@forceOrder"));
assert.ok(specs.find((spec) => spec.route === "public").url.includes("/public/stream?streams=solusdt@bookTicker/solusdt@depth"));

const updates = [];
const statuses = [];
const manager = new BinanceFuturesStreamManager({
  symbols: ["SOLUSDT"],
  streams: ["ticker", "bookTicker", "markPrice", "kline_1m", "depth", "forceOrder"],
  wsBaseUrl: "wss://example.test",
  webSocketFactory: (url) => new MockWebSocket(url),
  enableRestFallback: false,
  autoReconnect: false
});
manager.onEvent((update) => updates.push(update));
manager.onStatus((status) => statuses.push(status));
manager.start();

assert.equal(MockWebSocket.instances.length, 2);
const marketSocket = MockWebSocket.instances.find((socket) => socket.url.includes("/market/"));
const publicSocket = MockWebSocket.instances.find((socket) => socket.url.includes("/public/"));
assert.ok(marketSocket);
assert.ok(publicSocket);

marketSocket.emit("open");
publicSocket.emit("open");
assert.equal(statuses.filter((status) => status.type === "connected").length, 2);

marketSocket.emitJson({
  stream: "solusdt@ticker",
  data: {
    e: "24hrTicker",
    E: 1700000000000,
    s: "SOLUSDT",
    p: "1",
    P: "1.2",
    w: "111",
    c: "112",
    Q: "5",
    o: "110",
    h: "115",
    l: "109",
    v: "100000",
    q: "11200000",
    O: 1699913600000,
    C: 1700000000000,
    F: 1,
    L: 2,
    n: 1000
  }
});
publicSocket.emitJson({
  stream: "solusdt@bookTicker",
  data: {
    e: "bookTicker",
    E: 1700000001000,
    T: 1700000001000,
    s: "SOLUSDT",
    b: "111.9",
    B: "100",
    a: "112.1",
    A: "100"
  }
});
marketSocket.emitJson({
  stream: "solusdt@markPrice",
  data: {
    e: "markPriceUpdate",
    E: 1700000002000,
    s: "SOLUSDT",
    p: "112",
    i: "111.95",
    P: "112.01",
    r: "0.0001",
    T: 1700003600000
  }
});
marketSocket.emitJson({
  stream: "solusdt@kline_1m",
  data: {
    e: "kline",
    E: 1700000003000,
    s: "SOLUSDT",
    k: {
      t: 1700000000000,
      T: 1700000059999,
      s: "SOLUSDT",
      i: "1m",
      o: "111",
      h: "113",
      l: "110",
      c: "112",
      v: "900",
      n: 100,
      q: "100800",
      V: "450",
      Q: "50400"
    }
  }
});
publicSocket.emitJson({
  stream: "solusdt@depth",
  data: {
    e: "depthUpdate",
    E: 1700000004000,
    T: 1700000004001,
    s: "SOLUSDT",
    u: 123,
    b: [["111.8", "500"]],
    a: [["112.2", "500"]]
  }
});
marketSocket.emitJson({
  stream: "solusdt@forceOrder",
  data: {
    e: "forceOrder",
    E: 1700000005000,
    o: {
      s: "SOLUSDT",
      S: "SELL",
      o: "LIMIT",
      f: "IOC",
      q: "100",
      p: "111",
      ap: "111.5",
      X: "FILLED",
      l: "100",
      z: "100",
      T: 1700000004999
    }
  }
});

assert.equal(updates.length, 6);
assert.deepEqual(updates.map((update) => update.stream), ["ticker", "bookTicker", "markPrice", "kline_1m", "depth", "forceOrder"]);

const streamedState = manager.getState("solusdt");
assert.equal(streamedState.ticker.lastPrice, "112");
assert.equal(streamedState.bookTicker.bidPrice, "111.9");
assert.equal(streamedState.markPrice.markPrice, "112");
assert.equal(streamedState.klines["1m"].close, 112);
assert.equal(streamedState.depth.lastUpdateId, 123);
assert.equal(streamedState.forceOrder.side, "SELL");

manager.stop();

const fallbackUpdates = [];
const fallbackManager = new BinanceFuturesStreamManager({
  symbols: ["SOLUSDT"],
  streams: ["ticker", "bookTicker", "markPrice", "kline_1m", "kline_5m", "depth", "forceOrder"],
  client: new MockRestClient(),
  webSocketFactory: (url) => new MockWebSocket(url),
  enableRestFallback: false,
  autoReconnect: false
});
fallbackManager.onEvent((update) => fallbackUpdates.push(update));
const fallbackResult = await fallbackManager.pollFallbackOnce(["SOLUSDT"]);

assert.equal(fallbackResult.errors.length, 0);
assert.equal(fallbackResult.updates.length, 6);
assert.ok(fallbackResult.updates.every((update) => update.source === "rest"));
assert.deepEqual(fallbackResult.updates.map((update) => update.stream), ["ticker", "bookTicker", "markPrice", "kline_1m", "kline_5m", "depth"]);
assert.equal(fallbackUpdates.length, 6);

const fallbackState = fallbackManager.getState("SOLUSDT");
assert.equal(fallbackState.ticker.lastPrice, "112");
assert.equal(fallbackState.klines["1m"].close, 112);
assert.equal(fallbackState.klines["5m"].close, 113);
assert.equal(fallbackState.depth.lastUpdateId, 123);
assert.ok(fallbackState.lastRestFallbackAt);

console.log("futuresStreamManager tests passed");

function makeRawKline({ closeTime, price, volume }) {
  return [
    closeTime - 59999,
    String(price - 1),
    String(price + 1),
    String(price - 2),
    String(price),
    String(volume),
    closeTime,
    String(price * volume),
    100,
    String(volume / 2),
    String((price * volume) / 2),
    "0"
  ];
}
