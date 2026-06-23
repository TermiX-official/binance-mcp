import type {
    FuturesPaperPerformanceReport,
    FuturesPaperPerformanceTradeReview,
    FuturesPaperPerformanceOutputFormat
} from "../../types/futuresPerformance.js";

const CSV_HEADERS = [
    "recordType",
    "section",
    "key",
    "value",
    "positionId",
    "signalId",
    "analysisId",
    "symbol",
    "side",
    "setupType",
    "signalScore",
    "riskLabel",
    "openedAt",
    "closedAt",
    "holdMinutes",
    "entryPrice",
    "exitPrice",
    "markPrice",
    "exitEventType",
    "exitReason",
    "pnlPercent",
    "leveragedPnlPercent",
    "fundingRate",
    "estimatedFundingImpactPercent",
    "estimatedFundingCostPercent",
    "reasons",
    "warnings",
    "rejectionReasons"
] as const;

type CsvHeader = (typeof CSV_HEADERS)[number];
type CsvRow = Record<CsvHeader, string>;

export function formatFuturesPaperPerformanceReport(
    report: FuturesPaperPerformanceReport,
    format: FuturesPaperPerformanceOutputFormat = "json"
): string {
    switch (format) {
        case "markdown":
            return formatMarkdown(report);
        case "csv":
            return formatCsv(report);
        case "json":
        default:
            return JSON.stringify(report, null, 2);
    }
}

function formatMarkdown(report: FuturesPaperPerformanceReport): string {
    const lines: string[] = [
        "# Binance Futures Paper Performance",
        "",
        `Generated at: ${report.generatedAt}`,
        `Mode: ${report.mode}`,
        `Filters: ${formatFilters(report.filters)}`,
        "",
        "## Totals",
        markdownTable(
            ["Metric", "Value"],
            [
                ["Signals", report.totals.signals],
                ["Positions", report.totals.positions],
                ["Open Positions", report.totals.openPositions],
                ["Closed Positions", report.totals.closedPositions],
                ["Wins", report.totals.wins],
                ["Losses", report.totals.losses],
                ["Breakeven", report.totals.breakeven],
                ["Win Rate %", report.totals.winRatePercent],
                ["Average PnL %", report.totals.averagePnlPercent],
                ["Average Leveraged PnL %", report.totals.averageLeveragedPnlPercent],
                ["Total PnL %", report.totals.totalPnlPercent],
                ["Total Leveraged PnL %", report.totals.totalLeveragedPnlPercent],
                ["Best PnL %", report.totals.bestPnlPercent],
                ["Worst PnL %", report.totals.worstPnlPercent],
                ["Max Drawdown %", report.totals.maxDrawdownPercent],
                ["Average Hold Minutes", report.totals.averageHoldMinutes]
            ]
        ),
        "",
        "## Funding",
        markdownTable(
            ["Metric", "Value"],
            [
                ["Estimated Impact %", report.funding.estimatedImpactPercent],
                ["Estimated Cost %", report.funding.estimatedCostPercent]
            ]
        ),
        ""
    ];

    if (report.bySide.length > 0) {
        lines.push("## By Side");
        lines.push(markdownTable(["Side", "Trades", "Wins", "Losses", "Win Rate %", "Total PnL %"], report.bySide.map((bucket) => [
            bucket.key,
            bucket.trades,
            bucket.wins,
            bucket.losses,
            bucket.winRatePercent,
            bucket.totalPnlPercent
        ])));
        lines.push("");
    }

    if (report.bySetupType.length > 0) {
        lines.push("## By Setup Type");
        lines.push(markdownTable(["Setup Type", "Trades", "Wins", "Losses", "Win Rate %", "Total PnL %"], report.bySetupType.map((bucket) => [
            bucket.key,
            bucket.trades,
            bucket.wins,
            bucket.losses,
            bucket.winRatePercent,
            bucket.totalPnlPercent
        ])));
        lines.push("");
    }

    if (report.exitReasons.length > 0) {
        lines.push("## Exit Reasons");
        lines.push(markdownTable(["Event Type", "Count"], report.exitReasons.map((item) => [
            item.eventType,
            item.count
        ])));
        lines.push("");
    }

    lines.push("## Alert Deliveries");
    lines.push(markdownTable(
        ["Metric", "Value"],
        [
            ["Total", report.alertDeliveries.total],
            ["Sent", report.alertDeliveries.sent],
            ["Failed", report.alertDeliveries.failed],
            ["Skipped", report.alertDeliveries.skipped]
        ]
    ));
    lines.push("");

    lines.push("## Trade Reviews");
    lines.push(report.tradeReviews.length > 0
        ? markdownTable(
            [
                "Position ID",
                "Signal ID",
                "Analysis ID",
                "Symbol",
                "Side",
                "Setup Type",
                "Score",
                "Exit",
                "PnL %",
                "Leveraged PnL %",
                "Funding Cost %",
                "Hold Minutes",
                "Exit Reason"
            ],
            report.tradeReviews.map((review) => [
                review.positionId,
                review.signalId,
                review.analysisId,
                review.symbol,
                review.side,
                review.setupType,
                review.signalScore,
                review.exitEventType,
                review.pnlPercent,
                review.leveragedPnlPercent,
                review.estimatedFundingCostPercent,
                review.holdMinutes,
                review.exitReason
            ])
        )
        : "_No closed trades in the selected range._");
    lines.push("");

    lines.push("## False Positive Reviews");
    lines.push(report.falsePositiveReviews.length > 0
        ? markdownTable(
            [
                "Position ID",
                "Symbol",
                "Side",
                "Setup Type",
                "Exit Reason",
                "PnL %",
                "Signal Score"
            ],
            report.falsePositiveReviews.map((review) => [
                review.positionId,
                review.symbol,
                review.side,
                review.setupType,
                review.exitReason,
                review.pnlPercent,
                review.signalScore
            ])
        )
        : "_No false-positive trades in the selected range._");

    return lines.join("\n");
}

function formatCsv(report: FuturesPaperPerformanceReport): string {
    const rows: CsvRow[] = [];
    rows.push(...buildMetadataRows(report));
    rows.push(...buildSummaryRows(report));
    rows.push(...buildBucketRows("bySide", report.bySide.map((bucket) => ({
        key: bucket.key,
        value: `trades=${bucket.trades}; wins=${bucket.wins}; losses=${bucket.losses}; winRatePercent=${bucket.winRatePercent}; totalPnlPercent=${bucket.totalPnlPercent}`
    }))));
    rows.push(...buildBucketRows("bySetupType", report.bySetupType.map((bucket) => ({
        key: bucket.key,
        value: `trades=${bucket.trades}; wins=${bucket.wins}; losses=${bucket.losses}; winRatePercent=${bucket.winRatePercent}; totalPnlPercent=${bucket.totalPnlPercent}`
    }))));
    rows.push(...buildBucketRows("exitReasons", report.exitReasons.map((item) => ({
        key: item.eventType,
        value: String(item.count)
    }))));
    rows.push(...buildBucketRows("alertDeliveries", [
        { key: "total", value: String(report.alertDeliveries.total) },
        { key: "sent", value: String(report.alertDeliveries.sent) },
        { key: "failed", value: String(report.alertDeliveries.failed) },
        { key: "skipped", value: String(report.alertDeliveries.skipped) }
    ]));
    rows.push(...report.tradeReviews.map((review) => buildTradeReviewRow(review, "tradeReviews")));
    rows.push(...report.falsePositiveReviews.map((review) => buildTradeReviewRow(review, "falsePositiveReviews")));
    return toCsv(rows);
}

function buildMetadataRows(report: FuturesPaperPerformanceReport): CsvRow[] {
    const rows = [
        makeCsvRow({
            recordType: "metadata",
            section: "report",
            key: "generatedAt",
            value: report.generatedAt
        }),
        makeCsvRow({
            recordType: "metadata",
            section: "report",
            key: "mode",
            value: report.mode
        }),
        makeCsvRow({
            recordType: "metadata",
            section: "filters",
            key: "symbol",
            value: report.filters.symbol ?? ""
        }),
        makeCsvRow({
            recordType: "metadata",
            section: "filters",
            key: "startTime",
            value: report.filters.startTime ?? ""
        }),
        makeCsvRow({
            recordType: "metadata",
            section: "filters",
            key: "endTime",
            value: report.filters.endTime ?? ""
        })
    ];

    return rows.filter((row) => row.key === "generatedAt"
        || row.key === "mode"
        || row.value !== "");
}

function buildSummaryRows(report: FuturesPaperPerformanceReport): CsvRow[] {
    const totals = Object.entries(report.totals).map(([key, value]) => makeCsvRow({
        recordType: "summary",
        section: "totals",
        key,
        value: String(value)
    }));

    const funding = [
        makeCsvRow({
            recordType: "summary",
            section: "funding",
            key: "estimatedImpactPercent",
            value: String(report.funding.estimatedImpactPercent)
        }),
        makeCsvRow({
            recordType: "summary",
            section: "funding",
            key: "estimatedCostPercent",
            value: String(report.funding.estimatedCostPercent)
        })
    ];

    return [...totals, ...funding];
}

function buildBucketRows(section: string, entries: Array<{ key: string; value: string }>): CsvRow[] {
    return entries.map((entry) => makeCsvRow({
        recordType: "summary",
        section,
        key: entry.key,
        value: entry.value
    }));
}

function buildTradeReviewRow(review: FuturesPaperPerformanceTradeReview, section: string): CsvRow {
    return makeCsvRow({
        recordType: "tradeReview",
        section,
        key: review.positionId,
        value: review.exitReason,
        positionId: review.positionId,
        signalId: review.signalId,
        analysisId: review.analysisId,
        symbol: review.symbol,
        side: review.side,
        setupType: review.setupType,
        signalScore: String(review.signalScore),
        riskLabel: review.riskLabel,
        openedAt: review.openedAt,
        closedAt: review.closedAt,
        holdMinutes: String(review.holdMinutes),
        entryPrice: String(review.entryPrice),
        exitPrice: String(review.exitPrice),
        markPrice: String(review.markPrice),
        exitEventType: review.exitEventType,
        exitReason: review.exitReason,
        pnlPercent: String(review.pnlPercent),
        leveragedPnlPercent: String(review.leveragedPnlPercent),
        fundingRate: String(review.fundingRate),
        estimatedFundingImpactPercent: String(review.estimatedFundingImpactPercent),
        estimatedFundingCostPercent: String(review.estimatedFundingCostPercent),
        reasons: review.signalReasons.join(" | "),
        warnings: review.signalWarnings.join(" | "),
        rejectionReasons: review.signalRejectionReasons.join(" | ")
    });
}

function formatFilters(filters: FuturesPaperPerformanceReport["filters"]): string {
    const parts = [
        filters.symbol ? `symbol=${filters.symbol}` : "",
        filters.startTime ? `startTime=${filters.startTime}` : "",
        filters.endTime ? `endTime=${filters.endTime}` : ""
    ].filter(Boolean);
    return parts.length > 0 ? parts.join(", ") : "none";
}

function markdownTable(headers: string[], rows: Array<Array<string | number | undefined>>): string {
    if (rows.length === 0) return "_No rows._";
    const headerLine = `| ${headers.map((header) => escapeMarkdownCell(header)).join(" | ")} |`;
    const separatorLine = `| ${headers.map(() => "---").join(" | ")} |`;
    const bodyLines = rows.map((row) => `| ${row.map((cell) => escapeMarkdownCell(cell)).join(" | ")} |`);
    return [headerLine, separatorLine, ...bodyLines].join("\n");
}

function escapeMarkdownCell(value: string | number | undefined): string {
    if (value === undefined) return "";
    return String(value)
        .replaceAll("|", "\\|")
        .replaceAll("\n", "<br>");
}

function makeCsvRow(row: Partial<CsvRow>): CsvRow {
    const normalized = createEmptyCsvRow();
    for (const key of CSV_HEADERS) {
        normalized[key] = row[key] ?? "";
    }
    return normalized;
}

function createEmptyCsvRow(): CsvRow {
    return Object.fromEntries(CSV_HEADERS.map((key) => [key, ""])) as CsvRow;
}

function toCsv(rows: CsvRow[]): string {
    const lines = [
        CSV_HEADERS.join(","),
        ...rows.map((row) => CSV_HEADERS.map((key) => escapeCsvCell(row[key])).join(","))
    ];
    return lines.join("\n");
}

function escapeCsvCell(value: string): string {
    if (value.includes(",") || value.includes("\"") || value.includes("\n")) {
        return `"${value.replaceAll("\"", "\"\"")}"`;
    }
    return value;
}
