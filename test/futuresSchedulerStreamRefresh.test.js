import assert from "node:assert/strict";
import { runScheduledPaperMonitor } from "../build/services/futures-monitoring/scheduledPaperMonitor.js";

class SequencedRepository {
  constructor(sequences) {
    this.sequences = sequences;
    this.calls = 0;
  }

  async listOpenPositions() {
    const index = Math.min(this.calls, this.sequences.length - 1);
    this.calls += 1;
    return this.sequences[index].map((symbol) => ({
      id: `position-${symbol}`,
      symbol,
      status: "OPEN"
    }));
  }
}

class FakeStreamManager {
  constructor(symbols) {
    this.symbols = symbols;
    this.started = false;
    this.stopped = false;
    this.polls = [];
  }

  start() {
    this.started = true;
    return [];
  }

  stop() {
    this.stopped = true;
  }

  async pollFallbackOnce(symbols) {
    this.polls.push(symbols ?? this.symbols);
  }

  getState() {
    return undefined;
  }

  isConnected() {
    return false;
  }
}

const managers = [];
const streamManagersSeenByMonitor = [];
const repository = new SequencedRepository([
  ["SOLUSDT"],
  ["SOLUSDT", "ADAUSDT"],
  ["ADAUSDT"],
  []
]);

const summary = await runScheduledPaperMonitor(
  {
    intervalMs: 1000,
    maxRuns: 4,
    runImmediately: true,
    sendAlerts: false
  },
  {
    repository,
    sleep: async () => undefined,
    streamManagerFactory: (options) => {
      const manager = new FakeStreamManager(options.symbols);
      managers.push(manager);
      return manager;
    },
    monitorFn: async (_options, dependencies) => {
      streamManagersSeenByMonitor.push(dependencies.streamManager);
      return {
        monitoredAt: new Date().toISOString(),
        mode: "paper",
        count: 0,
        results: []
      };
    }
  }
);

assert.equal(summary.runs.length, 4);
assert.equal(repository.calls, 4);
assert.deepEqual(managers.map((manager) => manager.symbols), [
  ["SOLUSDT"],
  ["ADAUSDT", "SOLUSDT"],
  ["ADAUSDT"]
]);
assert.ok(managers.every((manager) => manager.started));
assert.deepEqual(managers.map((manager) => manager.polls), [
  [["SOLUSDT"]],
  [["ADAUSDT", "SOLUSDT"]],
  [["ADAUSDT"]]
]);
assert.deepEqual(managers.map((manager) => manager.stopped), [true, true, true]);
assert.deepEqual(
  streamManagersSeenByMonitor.map((manager) => manager?.symbols),
  [
    ["SOLUSDT"],
    ["ADAUSDT", "SOLUSDT"],
    ["ADAUSDT"],
    undefined
  ]
);

console.log("futuresSchedulerStreamRefresh tests passed");
