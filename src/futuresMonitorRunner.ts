import dotenv from "dotenv";
import {
    runScheduledPaperMonitor
} from "./services/futures-monitoring/scheduledPaperMonitor.js";
import { FuturesScheduledMonitorOptions } from "./types/futuresScheduler.js";

dotenv.config();

type CliOptions = Partial<FuturesScheduledMonitorOptions> & {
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
    console.error("Received SIGINT. Exiting after current monitor cycle.");
});
process.on("SIGTERM", () => {
    stopping = true;
    abortController.abort();
    console.error("Received SIGTERM. Exiting after current monitor cycle.");
});

const summary = await runScheduledPaperMonitor(
    {
        ...options,
        maxRuns: options.maxRuns ?? undefined,
        signal: abortController.signal
    },
    {
        onRun: (run) => {
            const resultCount = run.result?.count ?? 0;
            const events = run.result?.results.reduce((total, item) => total + item.events.length, 0) ?? 0;
            console.log(JSON.stringify({
                run: run.run,
                startedAt: run.startedAt,
                finishedAt: run.finishedAt,
                positionsMonitored: resultCount,
                eventsWritten: events,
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
            case "--funding-warning-abs-rate":
                parsed.fundingWarningAbsRate = parsePositiveFloat(arg, next);
                index += 1;
                break;
            case "--liquidation-buffer-warning-percent":
                parsed.liquidationBufferWarningPercent = parsePositiveFloat(arg, next);
                index += 1;
                break;
            case "--max-spread-percent":
                parsed.maxSpreadPercent = parsePositiveFloat(arg, next);
                index += 1;
                break;
            case "--volume-decay-relative-volume":
                parsed.volumeDecayRelativeVolume = parsePositiveFloat(arg, next);
                index += 1;
                break;
            case "--open-interest-divergence-percent":
                parsed.openInterestDivergencePercent = parsePositiveFloat(arg, next);
                index += 1;
                break;
            case "--stale-data-max-age-ms":
                parsed.staleDataMaxAgeMs = parsePositiveNumber(arg, next);
                index += 1;
                break;
            case "--max-hold-minutes":
                parsed.maxHoldMinutes = parsePositiveFloat(arg, next);
                index += 1;
                break;
            case "--stream-data-max-age-ms":
                parsed.streamDataMaxAgeMs = parsePositiveNumber(arg, next);
                index += 1;
                break;
            case "--max-events-per-run":
                parsed.maxEventsPerRun = parsePositiveNumber(arg, next);
                index += 1;
                break;
            case "--no-stream-data":
                parsed.preferStreamData = false;
                break;
            case "--no-immediate":
                parsed.runImmediately = false;
                break;
            case "--no-alerts":
                parsed.sendAlerts = false;
                break;
            case "--close-on-target":
                parsed.closeOnTarget = true;
                break;
            case "--no-close-on-target":
                parsed.closeOnTarget = false;
                break;
            case "--no-close-on-stop":
                parsed.closeOnStop = false;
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

function parsePositiveFloat(arg: string, value: string | undefined): number {
    const parsed = Number.parseFloat(requireValue(arg, value));
    if (!Number.isFinite(parsed) || parsed < 0) throw new Error(`${arg} must be a positive number`);
    return parsed;
}

function printHelp() {
    console.log(`Binance Futures paper monitor runner

Usage:
  npm run futures:monitor -- [options]

Options:
  --symbol SOLUSDT                         Monitor one symbol only
  --interval-ms 60000                      Interval between monitor cycles
  --max-runs 10                            Stop after N monitor cycles
  --no-immediate                           Wait one interval before first run
  --no-alerts                              Disable alert delivery for this runner
  --close-on-target                        Close paper positions when targets hit
  --no-close-on-target                     Keep target hits open
  --no-close-on-stop                       Do not close paper positions when stop hits
  --funding-warning-abs-rate 0.0005        Funding warning threshold
  --liquidation-buffer-warning-percent 8   Liquidation buffer warning threshold
  --max-spread-percent 0.12                Spread widening threshold
  --volume-decay-relative-volume 0.35      5m relative-volume decay threshold
  --open-interest-divergence-percent 20    Open-interest divergence threshold
  --stale-data-max-age-ms 600000           Stale market-data threshold
  --max-hold-minutes 240                   Max paper hold time
  --stream-data-max-age-ms 15000           Max cached stream age before REST fallback
  --no-stream-data                         Disable WebSocket stream snapshots
  --max-events-per-run 250                 Max events written per monitor cycle
`);
}
