import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const runnerPath = join(__dirname, "..", "build", "futuresMonitorRunner.js");
const helpOutput = execFileSync(process.execPath, [runnerPath, "--help"], {
  encoding: "utf8"
});

for (const flag of [
  "--close-on-stale-data",
  "--close-on-spread-widening",
  "--close-on-volume-decay",
  "--close-on-open-interest-divergence",
  "--no-close-on-max-hold"
]) {
  assert.equal(helpOutput.includes(flag), false);
}

for (const flag of [
  "--close-on-target",
  "--no-close-on-target",
  "--no-close-on-stop",
  "--max-spread-percent",
  "--volume-decay-relative-volume",
  "--open-interest-divergence-percent",
  "--stale-data-max-age-ms"
]) {
  assert.equal(helpOutput.includes(flag), true);
}

console.log("futuresMonitorRunner help test passed");
