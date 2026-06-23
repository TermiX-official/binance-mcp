import assert from "node:assert/strict";
import { runScheduledOpenOrderCleanup } from "../build/services/futures-execution/scheduledOpenOrderCleanup.js";

let currentTime = 0;
const cleanupCalls = [];
const observedRuns = [];

const summary = await runScheduledOpenOrderCleanup(
  {
    symbol: "SOLUSDT",
    intervalMs: 2000,
    maxRuns: 4,
    runImmediately: true,
    maxOrderAgeMs: 5000,
    cancelOrphanedProtectionOrders: true
  },
  {
    now: () => currentTime,
    sleep: async (ms) => {
      currentTime += ms;
    },
    env: {
      BINANCE_FUTURES_EXECUTION_MODE: "testnet",
      BINANCE_FUTURES_TESTNET_BASE_URL: "https://testnet.binancefuture.com",
      BINANCE_API_KEY: "test-key",
      BINANCE_API_SECRET: "test-secret"
    },
    onRun: (run) => {
      observedRuns.push(run);
    },
    cleanupFn: async (options) => {
      cleanupCalls.push({
        symbol: options.symbol,
        maxOrderAgeMs: options.maxOrderAgeMs,
        cancelOrphanedProtectionOrders: options.cancelOrphanedProtectionOrders,
        time: currentTime
      });

      if (cleanupCalls.length === 2) throw new Error("temporary cleanup failure");

      return {
        status: "reconciled",
        mode: "testnet",
        checkedAt: new Date(currentTime).toISOString(),
        symbol: options.symbol,
        maxOrderAgeMs: options.maxOrderAgeMs ?? 5000,
        totalOpenOrders: 1,
        staleOrders: 1,
        orphanedOrders: 0,
        canceledOrders: 1,
        skippedOrders: 0,
        failedOrders: 0,
        warnings: [],
        policy: {
          mode: "testnet",
          allowed: true,
          baseUrl: "https://testnet.binancefuture.com",
          liveExecutionEnabled: false,
          liveKillSwitch: false,
          hasCredentials: true
        },
        orders: []
      };
    }
  }
);

assert.equal(summary.mode, "cleanup");
assert.equal(summary.runs.length, 4);
assert.equal(cleanupCalls.length, 4);
assert.equal(observedRuns.length, 4);
assert.deepEqual(cleanupCalls.map((call) => call.time), [0, 2000, 4000, 6000]);
assert.equal(cleanupCalls[0].symbol, "SOLUSDT");
assert.equal(cleanupCalls[0].maxOrderAgeMs, 5000);
assert.equal(cleanupCalls[0].cancelOrphanedProtectionOrders, true);
assert.equal(summary.runs[0].result.mode, "testnet");
assert.match(summary.runs[1].errorMessage, /temporary cleanup failure/);
assert.equal(summary.runs[2].result.mode, "testnet");
assert.equal(summary.runs[3].result.mode, "testnet");

console.log("futuresSchedulerCleanupCadence tests passed");
