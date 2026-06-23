import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { getFuturesPaperPerformance } from "../../services/futures-performance/paperPerformance.js";
import { formatFuturesPaperPerformanceReport } from "../../services/futures-performance/paperPerformanceFormat.js";
import type { FuturesPaperPerformanceOutputFormat } from "../../types/futuresPerformance.js";

const paperPerformanceFormatSchema = z.enum(["json", "markdown", "csv"]);

export function registerBinanceFuturesPaperPerformance(server: McpServer) {
    server.tool(
        "binanceFuturesPaperPerformance",
        "Summarize locally persisted Binance Futures paper trading performance, including trade reviews, funding estimates, and false-positive review lists. Optionally export as JSON, Markdown, or CSV. Does not query Binance or place orders.",
        {
            symbol: z.string().optional().describe("Optional USD-M futures symbol filter, for example SOLUSDT"),
            startTime: z.string().optional().describe("Optional ISO start time filter"),
            endTime: z.string().optional().describe("Optional ISO end time filter"),
            format: paperPerformanceFormatSchema.optional().describe("Output format, default: json")
        },
        async (input) => {
            try {
                const result = await getFuturesPaperPerformance(input);
                const format = (input.format ?? "json") as FuturesPaperPerformanceOutputFormat;
                const text = formatFuturesPaperPerformanceReport(result, format);
                return {
                    content: [
                        {
                            type: "text",
                            text
                        }
                    ]
                };
            } catch (error) {
                const errorMessage = error instanceof Error ? error.message : String(error);
                return {
                    content: [
                        {
                            type: "text",
                            text: `Failed to summarize Binance futures paper performance: ${errorMessage}`
                        }
                    ],
                    isError: true
                };
            }
        }
    );
}
