import dotenv from "dotenv";
import { runScheduledPaperPerformanceReport } from "./services/futures-performance/scheduledPaperPerformanceReport.js";
import type { FuturesScheduledPaperPerformanceReportOptions } from "./types/futuresPerformanceScheduler.js";

dotenv.config();

type CliOptions = Partial<FuturesScheduledPaperPerformanceReportOptions> & {
    help?: boolean;
};

const options = parseArgs(process.argv.slice(2));

if (options.help) {
    printHelp();
    process.exit(0);
}

let stopping = false;
const abortController = new AbortController();
process.on("SIGINT", () => {
    stopping = true;
    abortController.abort();
    console.error("Received SIGINT. Exiting after current report cycle.");
});
process.on("SIGTERM", () => {
    stopping = true;
    abortController.abort();
    console.error("Received SIGTERM. Exiting after current report cycle.");
});

const summary = await runScheduledPaperPerformanceReport(
    {
        ...options,
        maxRuns: options.maxRuns ?? undefined,
        signal: abortController.signal
    },
    {
        onRun: (run) => {
            console.log(JSON.stringify({
                run: run.run,
                startedAt: run.startedAt,
                finishedAt: run.finishedAt,
                windowStartAt: run.windowStartAt,
                windowEndAt: run.windowEndAt,
                closedPositions: run.report?.totals.closedPositions ?? 0,
                winRatePercent: run.report?.totals.winRatePercent ?? 0,
                deliveries: run.deliveries?.length ?? 0,
                errorMessage: run.errorMessage
            }));

            if (stopping) return;
        }
    }
);

console.log(JSON.stringify({
    status: "complete",
    mode: summary.mode,
    startedAt: summary.startedAt,
    finishedAt: summary.finishedAt,
    runs: summary.runs.length
}));

function parseArgs(args: string[]): CliOptions {
    const parsed: CliOptions = {};

    for (let index = 0; index < args.length; index += 1) {
        const arg = args[index];
        const next = args[index + 1];

        switch (arg) {
            case "--help":
            case "-h":
                parsed.help = true;
                break;
            case "--symbol":
                parsed.symbol = requireValue(arg, next).toUpperCase();
                index += 1;
                break;
            case "--interval-ms":
                parsed.intervalMs = parsePositiveNumber(arg, next);
                index += 1;
                break;
            case "--max-runs":
                parsed.maxRuns = parsePositiveNumber(arg, next);
                index += 1;
                break;
            case "--window-hours":
                parsed.windowHours = parsePositiveNumber(arg, next);
                index += 1;
                break;
            case "--format":
                parsed.format = parseFormat(arg, next);
                index += 1;
                break;
            case "--no-immediate":
                parsed.runImmediately = false;
                break;
            case "--no-alerts":
                parsed.sendAlerts = false;
                break;
            default:
                throw new Error(`Unknown argument: ${arg}`);
        }
    }

    return parsed;
}

function requireValue(arg: string, value: string | undefined): string {
    if (!value || value.startsWith("--")) throw new Error(`${arg} requires a value`);
    return value;
}

function parsePositiveNumber(arg: string, value: string | undefined): number {
    const parsed = Number.parseInt(requireValue(arg, value), 10);
    if (!Number.isFinite(parsed) || parsed <= 0) throw new Error(`${arg} must be a positive integer`);
    return parsed;
}

function parseFormat(arg: string, value: string | undefined): NonNullable<FuturesScheduledPaperPerformanceReportOptions["format"]> {
    const parsed = requireValue(arg, value).toLowerCase();
    if (parsed === "json" || parsed === "markdown" || parsed === "csv") return parsed;
    throw new Error(`${arg} must be one of json, markdown, or csv`);
}

function printHelp() {
    console.log(`Binance Futures paper performance report runner

Usage:
  npm run futures:report -- [options]

Options:
  --symbol SOLUSDT               Report on one symbol only
  --interval-ms 60000            Interval between report cycles
  --max-runs 10                  Stop after N report cycles
  --window-hours 24              Lookback window for each report
  --format markdown              Output format: json, markdown, or csv
  --no-immediate                 Wait one interval before first run
  --no-alerts                    Generate the report without sending alerts
`);
}
