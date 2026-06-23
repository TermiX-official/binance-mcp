import dotenv from "dotenv";
import { getFuturesPaperPerformance } from "./services/futures-performance/paperPerformance.js";
import { formatFuturesPaperPerformanceReport } from "./services/futures-performance/paperPerformanceFormat.js";
import { FuturesMonitorRepository } from "./storage/futuresRepositories.js";
import type {
    FuturesPaperPerformanceOptions,
    FuturesPaperPerformanceOutputFormat
} from "./types/futuresPerformance.js";

dotenv.config();

type CliOptions = Partial<FuturesPaperPerformanceOptions> & {
    format?: FuturesPaperPerformanceOutputFormat;
    help?: boolean;
    windowHours?: number;
};

const options = parseArgs(process.argv.slice(2));

if (options.help) {
    printHelp();
    process.exit(0);
}

try {
    const output = await buildFuturesPaperPerformanceOutput(options);
    process.stdout.write(`${output}\n`);
} catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
}

export async function buildFuturesPaperPerformanceOutput(
    options: CliOptions = {},
    dependencies: {
        now?: () => number;
        repository?: FuturesMonitorRepository;
    } = {}
): Promise<string> {
    const repository = dependencies.repository ?? new FuturesMonitorRepository();
    const reportOptions = resolveReportOptions(options, dependencies.now ?? Date.now);
    const report = await getFuturesPaperPerformance(reportOptions, { repository });
    return formatFuturesPaperPerformanceReport(report, options.format ?? "markdown");
}

export function resolveReportOptions(
    options: CliOptions = {},
    now: () => number = Date.now
): FuturesPaperPerformanceOptions {
    const windowHours = options.windowHours ?? 24;
    const endTime = options.endTime ? normalizeIsoTimestamp("end-time", options.endTime) : new Date(now()).toISOString();
    const startTime = options.startTime
        ? normalizeIsoTimestamp("start-time", options.startTime)
        : new Date(Date.parse(endTime) - (windowHours * 60 * 60 * 1000)).toISOString();

    const reportOptions: FuturesPaperPerformanceOptions = {
        startTime,
        endTime
    };

    if (options.symbol) {
        reportOptions.symbol = options.symbol.toUpperCase();
    }

    return reportOptions;
}

export function parseArgs(args: string[]): CliOptions {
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
            case "--start-time":
                parsed.startTime = requireValue(arg, next);
                index += 1;
                break;
            case "--end-time":
                parsed.endTime = requireValue(arg, next);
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

function parseFormat(arg: string, value: string | undefined): FuturesPaperPerformanceOutputFormat {
    const parsed = requireValue(arg, value).toLowerCase();
    if (parsed === "json" || parsed === "markdown" || parsed === "csv") return parsed;
    throw new Error(`${arg} must be one of json, markdown, or csv`);
}

function normalizeIsoTimestamp(label: string, value: string): string {
    const parsed = Date.parse(value);
    if (!Number.isFinite(parsed)) {
        throw new Error(`${label} must be a valid ISO timestamp`);
    }

    return new Date(parsed).toISOString();
}

function printHelp() {
    console.log(`Binance Futures paper performance viewer

Usage:
  npm run futures:performance -- [options]

Options:
  --symbol SOLUSDT               Report on one symbol only
  --start-time 2026-06-08T00:00:00.000Z
                                 Explicit ISO start time
  --end-time 2026-06-09T00:00:00.000Z
                                 Explicit ISO end time
  --window-hours 24              Lookback window when start/end are omitted
  --format markdown              Output format: json, markdown, or csv
`);
}
