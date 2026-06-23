import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  executeFuturesLivePosition,
  executeFuturesTestnetPosition,
  getFuturesExecutionStatus
} from "../build/services/futures-execution/executor.js";
import { FuturesMonitorRepository } from "../build/storage/futuresRepositories.js";
import { FuturesJsonStore } from "../build/storage/jsonStore.js";

const disabledStatus = await getFuturesExecutionStatus({
  env: {
    BINANCE_FUTURES_EXECUTION_MODE: "disabled"
  }
});

assert.equal(disabledStatus.policy.mode, "disabled");
assert.match(disabledStatus.warnings[0], /sandbox execution/);

const killSwitchStatus = await getFuturesExecutionStatus({
  env: {
    BINANCE_FUTURES_EXECUTION_MODE: "live",
    BINANCE_FUTURES_ENABLE_LIVE_EXECUTION: "true",
    BINANCE_FUTURES_LIVE_KILL_SWITCH: "true"
  }
});

assert.equal(killSwitchStatus.policy.mode, "live");
assert.equal(killSwitchStatus.policy.allowed, false);
assert.match(killSwitchStatus.policy.reason ?? "", /kill switch/);

const storePath = join(tmpdir(), `futures-execution-${Date.now()}-${Math.random().toString(16).slice(2)}.json`);
const repository = new FuturesMonitorRepository(new FuturesJsonStore(storePath));

const savedAnalysis = await repository.saveAnalysis(makeAnalysis("SOLUSDT"));
const published = await repository.publishPaperSignal(savedAnalysis, {
  side: "LONG",
  minScore: 60
});

const requests = [];
const accountState = {
  balance: 500,
  available: 250,
  margin: 275,
  unrealized: 0
};

const fetchFn = async (input, init = {}) => {
  const url = new URL(String(input));
  const headers = new Headers(init.headers);
  requests.push({
    url: url.toString(),
    method: init.method ?? "GET",
    headers
  });

  if (url.pathname === "/fapi/v1/exchangeInfo") {
    return jsonResponse({
      symbols: [
        {
          symbol: "SOLUSDT",
          pair: "SOLUSDT",
          contractType: "PERPETUAL",
          status: "TRADING",
          baseAsset: "SOL",
          quoteAsset: "USDT",
          marginAsset: "USDT",
          filters: [
            { filterType: "PRICE_FILTER", tickSize: "0.01" },
            { filterType: "LOT_SIZE", stepSize: "0.001", minQty: "0.001", maxQty: "100000" },
            { filterType: "MARKET_LOT_SIZE", stepSize: "0.001", minQty: "0.001", maxQty: "100000" },
            { filterType: "MIN_NOTIONAL", notional: "5" }
          ]
        }
      ]
    });
  }

  if (url.pathname === "/fapi/v1/premiumIndex") {
    return jsonResponse({
      symbol: "SOLUSDT",
      markPrice: "100",
      indexPrice: "100",
      lastFundingRate: "0.0001",
      nextFundingTime: Date.now() + 3600000,
      time: Date.now()
    });
  }

  if (url.pathname === "/fapi/v3/balance") {
    return jsonResponse([
      {
        asset: "USDT",
        balance: String(accountState.balance),
        availableBalance: String(accountState.available),
        marginBalance: String(accountState.margin),
        unrealizedProfit: String(accountState.unrealized)
      }
    ]);
  }

  if (url.pathname === "/fapi/v3/account") {
    return jsonResponse({
      totalWalletBalance: String(accountState.balance),
      totalMarginBalance: String(accountState.margin),
      totalUnrealizedProfit: String(accountState.unrealized),
      availableBalance: String(accountState.available),
      positions: []
    });
  }

  if (url.pathname === "/fapi/v3/positionRisk") {
    return jsonResponse([]);
  }

  if (url.pathname === "/fapi/v1/marginType") {
    assert.equal(url.searchParams.get("symbol"), "SOLUSDT");
    assert.equal(url.searchParams.get("marginType"), "ISOLATED");
    assert.equal(url.searchParams.has("signature"), true);
    assert.equal(headers.get("X-MBX-APIKEY"), "test-key");
    return jsonResponse({ code: 200, msg: "success" });
  }

  if (url.pathname === "/fapi/v1/positionSide/dual") {
    assert.equal(url.searchParams.get("dualSidePosition"), "false");
    assert.equal(url.searchParams.has("signature"), true);
    return jsonResponse({ code: 200, msg: "success" });
  }

  if (url.pathname === "/fapi/v1/leverage") {
    assert.equal(url.searchParams.get("symbol"), "SOLUSDT");
    assert.equal(url.searchParams.get("leverage"), "3");
    assert.equal(url.searchParams.has("signature"), true);
    return jsonResponse({ leverage: 3, maxNotionalValue: "1000000", symbol: "SOLUSDT" });
  }

  if (url.pathname === "/fapi/v1/order") {
    const type = url.searchParams.get("type");
    const positionSide = url.searchParams.get("positionSide");
    const reduceOnly = url.searchParams.get("reduceOnly") === "true";
    const response = {
      symbol: "SOLUSDT",
      orderId: type === "MARKET" ? 101 : type === "STOP_MARKET" ? 102 : 103,
      status: type === "MARKET" ? "FILLED" : "NEW",
      side: url.searchParams.get("side"),
      type,
      reduceOnly,
      closePosition: url.searchParams.get("closePosition") === "true",
      positionSide,
      origQty: url.searchParams.get("quantity") ?? "0",
      executedQty: type === "MARKET" ? url.searchParams.get("quantity") ?? "0" : "0",
      avgPrice: type === "MARKET" ? "100" : "0",
      stopPrice: url.searchParams.get("stopPrice") ?? "0"
    };

    assert.equal(url.searchParams.has("signature"), true);
    assert.equal(positionSide, "BOTH");
    if (type === "MARKET") {
      assert.equal(reduceOnly, false);
      assert.equal(url.searchParams.has("closePosition"), false);
    } else {
      assert.equal(reduceOnly, true);
      assert.equal(url.searchParams.get("closePosition"), "true");
    }
    return jsonResponse(response);
  }

  throw new Error(`Unexpected request: ${url.pathname}`);
};

await assert.rejects(
  () => executeFuturesTestnetPosition(
    {
      positionId: published.position.id,
      marginUsd: 99
    },
    {
      repository,
      fetchFn,
      env: {
        BINANCE_FUTURES_EXECUTION_MODE: "disabled",
        BINANCE_API_KEY: "test-key",
        BINANCE_API_SECRET: "test-secret"
      }
    }
  ),
  /set BINANCE_FUTURES_EXECUTION_MODE=testnet/
);

await assert.rejects(
  () => executeFuturesLivePosition(
    {
      positionId: published.position.id,
      marginUsd: 99
    },
    {
      repository,
      fetchFn,
      env: {
        BINANCE_FUTURES_EXECUTION_MODE: "live",
        BINANCE_FUTURES_ENABLE_LIVE_EXECUTION: "true",
        BINANCE_FUTURES_LIVE_BASE_URL: "https://fapi.binance.com",
        BINANCE_API_KEY: "test-key",
        BINANCE_API_SECRET: "test-secret"
      }
    }
  ),
  /successful testnet execution/
);

const signedRequestsBeforeTestnet = requests.filter((request) => request.url.includes("signature=")).length;

const result = await executeFuturesTestnetPosition(
  {
    positionId: published.position.id,
    marginUsd: 99
  },
  {
    repository,
    fetchFn,
    env: {
      BINANCE_FUTURES_EXECUTION_MODE: "testnet",
      BINANCE_FUTURES_TESTNET_BASE_URL: "https://testnet.binancefuture.com",
      BINANCE_API_KEY: "test-key",
      BINANCE_API_SECRET: "test-secret"
    }
  }
);

assert.equal(result.status, "executed");
assert.equal(result.mode, "testnet");
assert.equal(result.symbol, "SOLUSDT");
assert.equal(result.side, "LONG");
assert.equal(result.leverage, 3);
assert.equal(result.marginUsd, 99);
assert.equal(result.quantity, 2.97);
assert.equal(result.markPrice, 100);
assert.equal(result.orders.length, 3);
assert.deepEqual(result.orders.map((order) => order.kind), ["ENTRY", "STOP", "TAKE_PROFIT"]);
assert.equal(result.account.availableBalance, 250);
assert.equal(result.policy.mode, "testnet");
assert.equal(result.policy.allowed, true);
assert.equal(result.policy.hasCredentials, true);
assert.equal(requests.filter((request) => request.url.includes("signature=")).length - signedRequestsBeforeTestnet, 10);
assert.ok(requests.some((request) => request.url.includes("/fapi/v1/order") && request.url.includes("type=MARKET")));
assert.ok(requests.some((request) => request.url.includes("/fapi/v1/order") && request.url.includes("type=STOP_MARKET")));
assert.ok(requests.some((request) => request.url.includes("/fapi/v1/order") && request.url.includes("type=TAKE_PROFIT_MARKET")));

const signedRequestsBeforeLive = requests.filter((request) => request.url.includes("signature=")).length;

const liveResult = await executeFuturesLivePosition(
  {
    positionId: published.position.id,
    marginUsd: 99
  },
  {
    repository,
    fetchFn,
    env: {
      BINANCE_FUTURES_EXECUTION_MODE: "live",
      BINANCE_FUTURES_ENABLE_LIVE_EXECUTION: "true",
      BINANCE_FUTURES_LIVE_BASE_URL: "https://fapi.binance.com",
      BINANCE_API_KEY: "test-key",
      BINANCE_API_SECRET: "test-secret"
    }
  }
);

assert.equal(liveResult.status, "executed");
assert.equal(liveResult.mode, "live");
assert.equal(liveResult.symbol, "SOLUSDT");
assert.equal(liveResult.side, "LONG");
assert.equal(liveResult.leverage, 3);
assert.equal(liveResult.marginUsd, 99);
assert.equal(liveResult.quantity, 2.97);
assert.equal(liveResult.markPrice, 100);
assert.equal(liveResult.orders.length, 3);
assert.deepEqual(liveResult.orders.map((order) => order.kind), ["ENTRY", "STOP", "TAKE_PROFIT"]);
assert.equal(liveResult.orders[0].order.positionSide, "BOTH");
assert.equal(liveResult.orders[1].order.positionSide, "BOTH");
assert.equal(liveResult.orders[1].order.reduceOnly, true);
assert.equal(liveResult.orders[2].order.reduceOnly, true);
assert.equal(liveResult.account.availableBalance, 250);
assert.equal(liveResult.policy.mode, "live");
assert.equal(liveResult.policy.allowed, true);
assert.equal(liveResult.policy.hasCredentials, true);
assert.equal(requests.filter((request) => request.url.includes("signature=")).length - signedRequestsBeforeLive, 10);

accountState.balance = 480;
accountState.available = 230;
accountState.margin = 255;
accountState.unrealized = 0;

const signedRequestsBeforeDailyLossBlock = requests.filter((request) => request.url.includes("signature=")).length;

await assert.rejects(
  () => executeFuturesLivePosition(
    {
      positionId: published.position.id,
      marginUsd: 99
    },
    {
      repository,
      fetchFn,
      env: {
        BINANCE_FUTURES_EXECUTION_MODE: "live",
        BINANCE_FUTURES_ENABLE_LIVE_EXECUTION: "true",
        BINANCE_FUTURES_LIVE_MAX_DAILY_LOSS_USD: "10",
        BINANCE_API_KEY: "test-key",
        BINANCE_API_SECRET: "test-secret"
      }
    }
  ),
  /daily loss .* exceeds limit 10/
);

const auditLogs = await repository.listExecutionAuditLogs({ symbol: "SOLUSDT" });
assert.equal(auditLogs.length, 7);
assert.deepEqual(auditLogs.map((log) => log.outcome), ["BLOCKED", "BLOCKED", "STARTED", "SUCCEEDED", "STARTED", "SUCCEEDED", "BLOCKED"]);
assert.equal(auditLogs[3].result.account.walletBalance, 500);
assert.deepEqual(auditLogs[5].result.orderKinds, ["ENTRY", "STOP", "TAKE_PROFIT"]);
assert.equal(auditLogs[6].result.dailyLossUsd, 20);
assert.equal(auditLogs[6].result.maxDailyLossUsd, 10);

const liveAuditLogs = await repository.listExecutionAuditLogs({ mode: "live", symbol: "SOLUSDT" });
const testnetAuditLogs = await repository.listExecutionAuditLogs({ mode: "testnet", symbol: "SOLUSDT" });
assert.equal(liveAuditLogs.length, 4);
assert.equal(testnetAuditLogs.length, 2);
assert.equal(requests.filter((request) => request.url.includes("signature=")).length - signedRequestsBeforeDailyLossBlock, 3);

console.log("futuresExecution tests passed");

function makeAnalysis(symbol) {
  const now = new Date().toISOString();
  const entryPlan = {
    entryPrice: 100,
    entryZoneLow: 99.7,
    entryZoneHigh: 100.3,
    invalidationPrice: 96,
    estimatedLiquidationPrice: 55,
    leverage: 3,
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

function jsonResponse(body) {
  return {
    ok: true,
    status: 200,
    statusText: "OK",
    json: async () => body,
    text: async () => JSON.stringify(body)
  };
}
