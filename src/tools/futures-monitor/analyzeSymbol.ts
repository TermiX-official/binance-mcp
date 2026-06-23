import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { analyzeFuturesSymbol } from "../../services/futures-analysis/analyzeSymbol.js";
import { FuturesMonitorRepository } from "../../storage/futuresRepositories.js";

const primaryIntervalSchema = z.enum(["1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h"]);
const trendIntervalSchema = z.enum(["15m", "30m", "1h", "2h", "4h", "1d"]);

export function registerBinanceFuturesAnalyzeSymbol(server: McpServer) {
    server.tool(
        "binanceFuturesAnalyzeSymbol",
        "Analyze one Binance USD-M futures symbol with klines, indicators, long/short setup detection, scoring, and paper-only entry plans.",
        {
            symbol: z.string().describe("USD-M futures symbol, for example SOLUSDT"),
            interval: primaryIntervalSchema.optional().describe("Primary analysis interval, default: 15m"),
            trendInterval: trendIntervalSchema.optional().describe("Higher timeframe trend interval, default: 1h"),
            candleLimit: z.number().int().positive().optional().describe("Number of candles per interval, default: 200"),
            maxSpreadPercent: z.number().optional().describe("Maximum acceptable bid/ask spread percentage, default: 0.05"),
            maxAbsFundingRate: z.number().optional().describe("Maximum absolute funding rate, default: 0.001"),
            maxMarkIndexDivergencePercent: z.number().optional().describe("Maximum mark/index divergence percentage, default: 0.15"),
            minOpenInterestUsd: z.number().optional().describe("Minimum open interest in USD, default: 5000000"),
            minRiskReward: z.number().optional().describe("Minimum risk/reward to target 1, default: 1.5"),
            maxLeverage: z.number().int().positive().optional().describe("Maximum paper leverage recommendation, default: 3"),
            persist: z.boolean().optional().describe("Persist the analysis snapshot to the local paper store, default: true")
        },
        async ({ symbol, persist, ...config }) => {
            try {
                const result = await analyzeFuturesSymbol(symbol, config);
                if (persist === false) {
                    return {
                        content: [
                            {
                                type: "text",
                                text: JSON.stringify({ persisted: false, analysis: result }, null, 2)
                            }
                        ]
                    };
                }

                const repository = new FuturesMonitorRepository();
                const stored = await repository.saveAnalysis(result);
                return {
                    content: [
                        {
                            type: "text",
                            text: JSON.stringify({
                                persisted: true,
                                analysisId: stored.id,
                                analysis: stored.result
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
                            text: `Failed to analyze Binance futures symbol: ${errorMessage}`
                        }
                    ],
                    isError: true
                };
            }
        }
    );
}
