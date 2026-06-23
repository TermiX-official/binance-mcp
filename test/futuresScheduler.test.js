import assert from "node:assert/strict";
import { runScheduledPaperMonitor } from "../build/services/futures-monitoring/scheduledPaperMonitor.js";

const calls = [];
const sleeps = [];
const observedRuns = [];

const summary = await runScheduledPaperMonitor(
  {
    symbol: "SOLUSDT",
    intervalMs: 1000,
    maxRuns: 3,
    runImmediately: true,
    sendAlerts: false,
    closeOnTarget: true,
    maxSpreadPercent: 0.08,
    volumeDecayRelativeVolume: 0.25,
    openInterestDivergencePercent: 18,
    staleDataMaxAgeMs: 120000,
    maxHoldMinutes: 90,
    preferStreamData: false,
    streamDataMaxAgeMs: 20000,
    closeOnStaleData: true,
    closeOnMaxHold: false,
    closeOnSpreadWidening: true,
    closeOnVolumeDecay: true,
    closeOnOpenInterestDivergence: true,
    maxEventsPerRun: 10
  },
  {
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    onRun: (run) => {
      observedRuns.push(run);
    },
    monitorFn: async (options) => {
      calls.push(options);
      if (calls.length === 2) throw new Error("temporary monitor failure");
      return {
        monitoredAt: new Date().toISOString(),
        mode: "paper",
        count: 0,
        results: []
      };
    }
  }
);

assert.equal(summary.mode, "paper");
assert.equal(summary.runs.length, 3);
assert.equal(calls.length, 3);
assert.equal(observedRuns.length, 3);
assert.deepEqual(sleeps, [1000, 1000]);
assert.equal(calls[0].symbol, "SOLUSDT");
assert.equal(calls[0].sendAlerts, false);
assert.equal(calls[0].closeOnTarget, true);
assert.equal(calls[0].maxSpreadPercent, 0.08);
assert.equal(calls[0].volumeDecayRelativeVolume, 0.25);
assert.equal(calls[0].openInterestDivergencePercent, 18);
assert.equal(calls[0].staleDataMaxAgeMs, 120000);
assert.equal(calls[0].maxHoldMinutes, 90);
assert.equal(calls[0].preferStreamData, false);
assert.equal(calls[0].streamDataMaxAgeMs, 20000);
assert.equal(calls[0].closeOnStaleData, true);
assert.equal(calls[0].closeOnMaxHold, false);
assert.equal(calls[0].closeOnSpreadWidening, true);
assert.equal(calls[0].closeOnVolumeDecay, true);
assert.equal(calls[0].closeOnOpenInterestDivergence, true);
assert.equal(calls[0].maxEventsPerRun, 10);
assert.equal(summary.runs[0].result.mode, "paper");
assert.match(summary.runs[1].errorMessage, /temporary monitor failure/);
assert.equal(summary.runs[2].result.mode, "paper");

console.log("futuresScheduler tests passed");
