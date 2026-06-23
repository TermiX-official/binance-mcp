import dotenv from "dotenv";
import { runScheduledOpenOrderCleanup } from "./services/futures-execution/scheduledOpenOrderCleanup.js";
import { FuturesScheduledOpenOrderCleanupOptions } from "./types/futuresCleanupScheduler.js";

dotenv.config();

type CliOptions = Partial<FuturesScheduledOpenOrderCleanupOptions> & {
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
    console.error("Received SIGINT. Exiting after current cleanup cycle.");
});
process.on("SIGTERM", () => {
    stopping = true;
    abortController.abort();
    console.error("Received SIGTERM. Exiting after current cleanup cycle.");
});

const summary = await runScheduledOpenOrderCleanup(
    {
        ...options,
        maxRuns: options.maxRuns ?? undefined,
        signal: abortController.signal
    },
    {
        onRun: (run) => {
            const canceledOrders = run.result?.canceledOrders ?? 0;
            console.log(JSON.stringify({
                run: run.run,
                startedAt: run.startedAt,
                finishedAt: run.finishedAt,
                canceledOrders,
                staleOrders: run.result?.staleOrders ?? 0,
                orphanedOrders: run.result?.orphanedOrders ?? 0,
                failedOrders: run.result?.failedOrders ?? 0,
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
            case "--max-order-age-ms":
                parsed.maxOrderAgeMs = parsePositiveNumber(arg, next);
                index += 1;
                break;
            case "--no-immediate":
                parsed.runImmediately = false;
                break;
            case "--no-cancel-orphaned-protection-orders":
                parsed.cancelOrphanedProtectionOrders = false;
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

function printHelp() {
    console.log(`Binance Futures open-order cleanup runner

Usage:
  npm run futures:cleanup -- [options]

Options:
  --symbol SOLUSDT                         Clean up one symbol only
  --interval-ms 300000                     Interval between cleanup cycles
  --max-runs 10                            Stop after N cleanup cycles
  --no-immediate                           Wait one interval before first run
  --max-order-age-ms 86400000              Maximum open-order age before cancellation
  --no-cancel-orphaned-protection-orders   Keep protection orders after the position is closed
`);
}
