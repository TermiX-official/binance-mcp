import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cleanupStaleFuturesOpenOrders } from "../build/services/futures-execution/orderMaintenance.js";
import { FuturesMonitorRepository } from "../build/storage/futuresRepositories.js";
import { FuturesJsonStore } from "../build/storage/jsonStore.js";

class MockExecutionClient {
  constructor({ openOrders, positionRisk }) {
    this.openOrdersData = [...openOrders];
    this.positionRiskData = [...positionRisk];
    this.cancelledOrderIds = [];
  }

  async openOrders(symbol) {
    if (!symbol) return [...this.openOrdersData];
    return this.openOrdersData.filter((order) => order.symbol === symbol);
  }

  async positionRisk(symbol) {
    if (!symbol) return [...this.positionRiskData];
    return this.positionRiskData.filter((position) => position.symbol === symbol);
  }

  async cancelOrder(symbol, orderId) {
    const order = this.openOrdersData.find((item) => item.symbol === symbol && item.orderId === orderId);
    if (!order) {
      throw new Error(`Order not found: ${symbol}#${orderId}`);
    }

    this.cancelledOrderIds.push(orderId);
    this.openOrdersData = this.openOrdersData.filter((item) => !(item.symbol === symbol && item.orderId === orderId));
    return {
      symbol,
      orderId,
      status: "CANCELED"
    };
  }
}

const blockedStorePath = join(tmpdir(), `futures-open-order-maintenance-blocked-${Date.now()}-${Math.random().toString(16).slice(2)}.json`);
const blockedRepository = new FuturesMonitorRepository(new FuturesJsonStore(blockedStorePath));

await assert.rejects(
  () => cleanupStaleFuturesOpenOrders(
    {},
    {
      repository: blockedRepository,
      env: {
        BINANCE_FUTURES_EXECUTION_MODE: "disabled"
      }
    }
  ),
  /sandbox execution/
);

const storePath = join(tmpdir(), `futures-open-order-maintenance-${Date.now()}-${Math.random().toString(16).slice(2)}.json`);
const repository = new FuturesMonitorRepository(new FuturesJsonStore(storePath));

const now = Date.now();
const openOrders = [
  {
    symbol: "LIVEUSDT",
    orderId: 11,
    clientOrderId: "live-stale",
    side: "BUY",
    type: "LIMIT",
    status: "NEW",
    origQty: "1",
    executedQty: "0",
    reduceOnly: false,
    closePosition: false,
    positionSide: "BOTH",
    time: now - (3 * 60 * 60 * 1000),
    updateTime: now - (3 * 60 * 60 * 1000)
  },
  {
    symbol: "LIVEUSDT",
    orderId: 12,
    clientOrderId: "live-fresh-protect",
    side: "SELL",
    type: "STOP_MARKET",
    status: "NEW",
    origQty: "0",
    executedQty: "0",
    reduceOnly: true,
    closePosition: true,
    positionSide: "BOTH",
    time: now - (5 * 60 * 1000),
    updateTime: now - (5 * 60 * 1000)
  },
  {
    symbol: "CLOSEDUSDT",
    orderId: 21,
    clientOrderId: "closed-stop",
    side: "SELL",
    type: "STOP_MARKET",
    status: "NEW",
    origQty: "0",
    executedQty: "0",
    reduceOnly: true,
    closePosition: true,
    positionSide: "BOTH",
    time: now - (5 * 60 * 1000),
    updateTime: now - (5 * 60 * 1000)
  },
  {
    symbol: "CLOSEDUSDT",
    orderId: 22,
    clientOrderId: "closed-tp",
    side: "SELL",
    type: "TAKE_PROFIT_MARKET",
    status: "NEW",
    origQty: "0",
    executedQty: "0",
    reduceOnly: true,
    closePosition: true,
    positionSide: "BOTH",
    time: now - (5 * 60 * 1000),
    updateTime: now - (5 * 60 * 1000)
  }
];

const positionRisk = [
  {
    symbol: "LIVEUSDT",
    positionSide: "BOTH",
    positionAmt: "0.75",
    entryPrice: "100",
    markPrice: "101",
    liquidationPrice: "70",
    notional: "75",
    leverage: "3",
    marginType: "ISOLATED"
  },
  {
    symbol: "CLOSEDUSDT",
    positionSide: "BOTH",
    positionAmt: "0",
    entryPrice: "50",
    markPrice: "49",
    liquidationPrice: "35",
    notional: "0",
    leverage: "3",
    marginType: "ISOLATED"
  }
];

const client = new MockExecutionClient({ openOrders, positionRisk });

const result = await cleanupStaleFuturesOpenOrders(
  {
    maxOrderAgeMs: 60 * 60 * 1000
  },
  {
    repository,
    executionClient: client,
    env: {
      BINANCE_FUTURES_EXECUTION_MODE: "testnet",
      BINANCE_FUTURES_TESTNET_BASE_URL: "https://testnet.binancefuture.com",
      BINANCE_API_KEY: "test-key",
      BINANCE_API_SECRET: "test-secret"
    }
  }
);

assert.equal(result.status, "reconciled");
assert.equal(result.mode, "testnet");
assert.equal(result.totalOpenOrders, 4);
assert.equal(result.staleOrders, 1);
assert.equal(result.orphanedOrders, 2);
assert.equal(result.canceledOrders, 3);
assert.equal(result.skippedOrders, 1);
assert.equal(result.failedOrders, 0);
assert.deepEqual(result.orders.map((entry) => entry.order.orderId), [11, 12, 21, 22]);
assert.deepEqual(result.orders.map((entry) => entry.canceled), [true, false, true, true]);
assert.equal(result.orders[0].reason, "canceled stale order older than 3600000ms");
assert.match(result.orders[1].reason, /kept; age \d+ms is within the 3600000ms window/);
assert.equal(result.orders[2].reason, "canceled orphaned protection order after the live position was closed");
assert.equal(result.orders[3].reason, "canceled orphaned protection order after the live position was closed");
assert.deepEqual(client.cancelledOrderIds, [11, 21, 22]);

const auditLogs = await repository.listExecutionAuditLogs({ mode: "testnet" });
assert.equal(auditLogs.length, 2);
assert.deepEqual(auditLogs.map((log) => log.outcome), ["STARTED", "SUCCEEDED"]);
assert.equal(auditLogs[1].result.canceledOrders, 3);

console.log("futuresOpenOrderMaintenance tests passed");
