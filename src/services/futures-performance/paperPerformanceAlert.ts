import type { FuturesAlertPayload } from "../../types/futuresAlerts.js";
import type {
    FuturesPaperPerformanceReport,
    FuturesPaperPerformanceOutputFormat
} from "../../types/futuresPerformance.js";
import { formatFuturesPaperPerformanceReport } from "./paperPerformanceFormat.js";

export function formatFuturesPaperPerformanceReportAlert(
    report: FuturesPaperPerformanceReport,
    format: FuturesPaperPerformanceOutputFormat = "markdown"
): FuturesAlertPayload {
    const scope = report.filters.symbol ? `${report.filters.symbol}` : "all symbols";

    return {
        kind: "PERFORMANCE_REPORT",
        title: `FUTURES PERFORMANCE REPORT: ${scope}`,
        symbol: report.filters.symbol,
        message: formatFuturesPaperPerformanceReport(report, format),
        metadata: {
            format,
            generatedAt: report.generatedAt,
            filters: report.filters,
            totals: report.totals,
            funding: report.funding,
            tradeReviews: report.tradeReviews.length,
            falsePositiveReviews: report.falsePositiveReviews.length
        }
    };
}
