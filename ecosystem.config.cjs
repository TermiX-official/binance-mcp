const { join } = require("node:path");

const cwd = __dirname;
const buildPath = (file) => join(cwd, "build", file);

/**
 * PM2 ecosystem config for running the three futures workers side by side.
 *
 * Run `npm run build` first, then start with:
 *   pm2 start ecosystem.config.cjs
 */
module.exports = {
    apps: [
        {
            name: "futures-monitor",
            script: buildPath("futuresMonitorRunner.js"),
            interpreter: "node",
            cwd,
            instances: 1,
            autorestart: true,
            watch: false,
            max_restarts: 10,
            env: {
                NODE_ENV: "production"
            },
            args: ["--interval-ms", "60000"]
        },
        {
            name: "futures-cleanup",
            script: buildPath("futuresOpenOrderCleanupRunner.js"),
            interpreter: "node",
            cwd,
            instances: 1,
            autorestart: true,
            watch: false,
            max_restarts: 10,
            env: {
                NODE_ENV: "production"
            },
            args: [
                "--interval-ms",
                "300000",
                "--max-order-age-ms",
                "86400000"
            ]
        },
        {
            name: "futures-report",
            script: buildPath("futuresPaperPerformanceReportRunner.js"),
            interpreter: "node",
            cwd,
            instances: 1,
            autorestart: true,
            watch: false,
            max_restarts: 10,
            env: {
                NODE_ENV: "production"
            },
            args: [
                "--interval-ms",
                "86400000",
                "--window-hours",
                "24",
                "--format",
                "markdown"
            ]
        }
    ]
};
