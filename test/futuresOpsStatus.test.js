import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const {
    buildPm2ProcessEntries,
    matchesWorkerProcess,
    resolveWorkerStatuses
} = require("../scripts/futuresOpsStatus.cjs");

const workers = [
    {
        name: "futures-monitor",
        script: "/Users/logos/Documents/projects/Agentic/trades/livetrades/binance-mcp/build/futuresMonitorRunner.js",
        scriptBasename: "futuresMonitorRunner.js"
    },
    {
        name: "futures-cleanup",
        script: "/Users/logos/Documents/projects/Agentic/trades/livetrades/binance-mcp/build/futuresOpenOrderCleanupRunner.js",
        scriptBasename: "futuresOpenOrderCleanupRunner.js"
    },
    {
        name: "futures-report",
        script: "/Users/logos/Documents/projects/Agentic/trades/livetrades/binance-mcp/build/futuresPaperPerformanceReportRunner.js",
        scriptBasename: "futuresPaperPerformanceReportRunner.js"
    }
];

const processes = [
    {
        command: "node /Users/logos/Documents/projects/Agentic/trades/livetrades/binance-mcp/build/futuresMonitorRunner.js --interval-ms 60000",
        cpu: 2.5,
        memoryBytes: 16 * 1024 * 1024,
        pid: 10101,
        startedAt: new Date("2026-06-09T16:00:00Z").getTime()
    },
    {
        command: "node build/futuresOpenOrderCleanupRunner.js --interval-ms 300000 --max-order-age-ms 86400000",
        cpu: 1.25,
        memoryBytes: 24 * 1024 * 1024,
        pid: 20202,
        startedAt: new Date("2026-06-09T16:05:00Z").getTime()
    },
    {
        command: "node /Users/logos/Documents/projects/Agentic/trades/livetrades/binance-mcp/build/otherRunner.js",
        cpu: 0,
        memoryBytes: 0,
        pid: 30303,
        startedAt: new Date("2026-06-09T16:10:00Z").getTime()
    }
];

assert.equal(matchesWorkerProcess(processes[0].command, workers[0]), true);
assert.equal(matchesWorkerProcess(processes[1].command, workers[1]), true);
assert.equal(matchesWorkerProcess(processes[2].command, workers[2]), false);

const statuses = resolveWorkerStatuses(processes, workers);
assert.deepEqual(
    statuses.map(({ name, pid, status }) => ({ name, pid, status })),
    [
        { name: "futures-monitor", pid: 10101, status: "online" },
        { name: "futures-cleanup", pid: 20202, status: "online" },
        { name: "futures-report", pid: null, status: "stopped" }
    ]
);

const entries = buildPm2ProcessEntries(processes, workers);
assert.equal(entries[0].pm2_env.status, "online");
assert.equal(entries[0].pm2_env.exec_mode, "fork_mode");
assert.equal(entries[0].pm2_env.watch, false);
assert.equal(entries[0].monit.cpu, 2.5);
assert.equal(entries[0].monit.memory, 16 * 1024 * 1024);
assert.equal(entries[2].pm2_env.status, "stopped");
assert.equal(entries[2].pid, 0);

console.log("futuresOpsStatus tests passed");
