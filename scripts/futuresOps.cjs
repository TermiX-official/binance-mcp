#!/usr/bin/env node

const { spawnSync } = require("node:child_process");
const { resolve } = require("node:path");
const { printCurrentStatus } = require("./futuresOpsStatus.cjs");

const command = process.argv[2];

if (!command || (command !== "start" && command !== "status")) {
    console.error("Usage: node scripts/futuresOps.cjs <start|status>");
    process.exit(1);
}

const pm2Bin = resolve(
    __dirname,
    "..",
    "node_modules",
    ".bin",
    process.platform === "win32" ? "pm2.cmd" : "pm2"
);

const pm2Home = process.env.PM2_HOME ?? resolve(__dirname, "..", ".pm2");
const args = ["start", "ecosystem.config.cjs"];

if (command === "status") {
    try {
        printCurrentStatus({ pm2Home });
        process.exit(0);
    } catch (error) {
        console.error(error instanceof Error ? error.message : String(error));
        process.exit(1);
    }
}

const result = spawnSync(pm2Bin, args, {
    stdio: "inherit",
    env: {
        ...process.env,
        PM2_DISCRETE_MODE: "true",
        PM2_HOME: pm2Home,
        PM2_NO_INTERACTION: "true"
    }
});

process.exit(result.status ?? 1);
