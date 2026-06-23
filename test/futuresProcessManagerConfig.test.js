import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ecosystemConfig from "../ecosystem.config.cjs";

assert.equal(ecosystemConfig.apps.length, 3);

const names = ecosystemConfig.apps.map((app) => app.name);
assert.deepEqual(names, ["futures-monitor", "futures-cleanup", "futures-report"]);

const monitor = ecosystemConfig.apps[0];
const cleanup = ecosystemConfig.apps[1];
const report = ecosystemConfig.apps[2];

assert.ok(monitor.script.endsWith("build/futuresMonitorRunner.js"));
assert.ok(cleanup.script.endsWith("build/futuresOpenOrderCleanupRunner.js"));
assert.ok(report.script.endsWith("build/futuresPaperPerformanceReportRunner.js"));
assert.deepEqual(monitor.args, ["--interval-ms", "60000"]);
assert.deepEqual(cleanup.args, ["--interval-ms", "300000", "--max-order-age-ms", "86400000"]);
assert.deepEqual(report.args, ["--interval-ms", "86400000", "--window-hours", "24", "--format", "markdown"]);
assert.equal(monitor.interpreter, "node");
assert.equal(cleanup.autorestart, true);
assert.equal(report.watch, false);

const packageJson = JSON.parse(
  await readFile(new URL("../package.json", import.meta.url), "utf8")
);
assert.equal(packageJson.scripts["futures:ops"], "npm run build && node ./scripts/futuresOps.cjs start");
assert.equal(packageJson.scripts["futures:ops:status"], "node ./scripts/futuresOps.cjs status");

console.log("futuresProcessManagerConfig tests passed");
