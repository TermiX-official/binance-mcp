import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { analyzeFuturesSymbol } from "../../services/futures-analysis/analyzeSymbol.js";
import { formatEntrySignalAlert } from "../../services/alerts/futuresAlertFormatter.js";
import { dispatchFuturesAlert } from "../../services/alerts/futuresAlertService.js";
import { FuturesMonitorRepository } from "../../storage/futuresRepositories.js";

const primaryIntervalSchema = z.enum(["1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h"]);
const trendIntervalSchema = z.enum(["15m", "30m", "1h", "2h", "4h", "1d"]);

export function registerBinanceFuturesPublishEntrySignal(server: McpServer) {
    server.tool(
        "binanceFuturesPublishEntrySignal",
        "Analyze a Binance USD-M futures symbol, persist the analysis, and publish a paper entry signal with an open paper position. Does not place real orders.",
        {
            symbol: z.string().describe("USD-M futures symbol, for example SOLUSDT"),
            side: z.enum(["LONG", "SHORT"]).describe("Paper position direction to publish"),
            minScore: z.number().optional().describe("Minimum score required to publish, default: 60"),
            allowWatchOnly: z.boolean().optional().describe("Allow publishing even when rejection reasons exist, default: false"),
            interval: primaryIntervalSchema.optional().describe("Primary analysis interval, default: 15m"),
            trendInterval: trendIntervalSchema.optional().describe("Higher timeframe trend interval, default: 1h"),
            candleLimit: z.number().int().positive().optional().describe("Number of candles per interval, default: 200"),
            maxSpreadPercent: z.number().optional().describe("Maximum acceptable bid/ask spread percentage, default: 0.05"),
            maxAbsFundingRate: z.number().optional().describe("Maximum absolute funding rate, default: 0.001"),
            maxMarkIndexDivergencePercent: z.number().optional().describe("Maximum mark/index divergence percentage, default: 0.15"),
            minOpenInterestUsd: z.number().optional().describe("Minimum open interest in USD, default: 5000000"),
            minRiskReward: z.number().optional().describe("Minimum risk/reward to target 1, default: 1.5"),
            maxLeverage: z.number().int().positive().optional().describe("Maximum paper leverage recommendation, default: 3"),
            sendAlerts: z.boolean().optional().describe("Send configured Telegram/Discord/webhook alerts after publishing, default: true")
        },
        async ({ symbol, side, minScore, allowWatchOnly, sendAlerts, ...config }) => {
            try {
                const analysis = await analyzeFuturesSymbol(symbol, config);
                const repository = new FuturesMonitorRepository();
                const storedAnalysis = await repository.saveAnalysis(analysis);
                const published = await repository.publishPaperSignal(storedAnalysis, {
                    side,
                    minScore: minScore ?? 60,
                    allowWatchOnly: allowWatchOnly ?? false
                });
                const alertDeliveries = sendAlerts === false
                    ? []
                    : await dispatchFuturesAlert(
                        formatEntrySignalAlert(published.signal, published.position),
                        published.signal.id,
                        { repository }
                    );

                return {
                    content: [
                        {
                            type: "text",
                            text: JSON.stringify({
                                status: "published",
                                mode: "paper",
                                analysisId: published.analysis.id,
                                signal: published.signal,
                                position: published.position,
                                event: published.event,
                                alertDeliveries
                            }, null, 2)
                        }
                    ]
                };
            } catch (error) {
                const errorMessage = error instanceof Error ? error.message : String(error);
                return {
                    content: [
                        {
                            type: "text",
                            text: `Failed to publish Binance futures paper entry signal: ${errorMessage}`
                        }
                    ],
                    isError: true
                };
            }
        }
    );
}
