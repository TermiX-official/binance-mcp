import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";

const tempPm2Home = mkdtempSync(join(tmpdir(), "futures-ops-status-"));
mkdirSync(join(tempPm2Home, "pids"), { recursive: true });

writeFileSync(join(tempPm2Home, "pids", "futures-monitor-0.pid"), `${process.pid}\n`);
writeFileSync(join(tempPm2Home, "pids", "futures-cleanup-1.pid"), "999999\n");

process.env.PM2_HOME = tempPm2Home;

const require = createRequire(import.meta.url);
const {
    buildPm2ProcessEntries,
    readProcessTableDetailed,
    resolveWorkerStatuses
} = require("../scripts/futuresOpsStatus.cjs");

const snapshots = readProcessTableDetailed();
assert.equal(snapshots.length, 1);
assert.equal(snapshots[0].pid, process.pid);
assert.equal(snapshots[0].command.endsWith("futuresMonitorRunner.js"), true);

const statuses = resolveWorkerStatuses(snapshots);
assert.deepEqual(
    statuses.map(({ name, pid, status }) => ({ name, pid, status })),
    [
        { name: "futures-monitor", pid: process.pid, status: "online" },
        { name: "futures-cleanup", pid: null, status: "stopped" },
        { name: "futures-report", pid: null, status: "stopped" }
    ]
);

const entries = buildPm2ProcessEntries(snapshots);
assert.equal(entries[0].pm2_env.status, "online");
assert.equal(entries[1].pm2_env.status, "stopped");
assert.equal(entries[2].pm2_env.status, "stopped");

console.log("futuresOpsStatus pid-file tests passed");
