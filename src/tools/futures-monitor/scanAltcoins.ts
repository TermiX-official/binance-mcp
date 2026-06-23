import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { scanFuturesAltcoins } from "../../services/futures-scanner/futuresScanner.js";

export function registerBinanceFuturesScanAltcoins(server: McpServer) {
    server.tool(
        "binanceFuturesScanAltcoins",
        "Scan Binance USD-M perpetual futures for read-only altcoin long/short candidates. Returns ranked paper-mode candidates and does not place orders.",
        {
            quoteAssets: z.array(z.string()).optional().describe("Quote assets to scan, default: USDT"),
            marginAssets: z.array(z.string()).optional().describe("Margin assets to allow, default: USDT"),
            excludeBaseAssets: z.array(z.string()).optional().describe("Base assets to exclude from the scan"),
            minQuoteVolume24h: z.number().optional().describe("Minimum 24h quote volume in USD, default: 25000000"),
            minTrades24h: z.number().optional().describe("Minimum 24h trade count, default: 25000"),
            maxSpreadPercent: z.number().optional().describe("Maximum bid/ask spread percentage, default: 0.05"),
            maxAbsFundingRate: z.number().optional().describe("Maximum absolute funding rate, default: 0.001"),
            maxMarkIndexDivergencePercent: z.number().optional().describe("Maximum mark/index divergence percentage, default: 0.15"),
            minOpenInterestUsd: z.number().optional().describe("Minimum open interest in USD, default: 5000000"),
            minOrderBookDepthUsd: z.number().optional().describe("Minimum 0.5% order book depth per side in USD, default: 250000"),
            maxSymbolsToAnalyze: z.number().int().positive().optional().describe("Maximum candidates to return, default: 25"),
            openInterestProbeLimit: z.number().int().positive().optional().describe("Number of pre-filtered symbols to enrich with open interest, default: 120")
        },
        async (input) => {
            try {
                const result = await scanFuturesAltcoins(input);
                return {
                    content: [
                        {
                            type: "text",
                            text: JSON.stringify(result, null, 2)
                        }
                    ]
                };
            } catch (error) {
                const errorMessage = error instanceof Error ? error.message : String(error);
                return {
                    content: [
                        {
                            type: "text",
                            text: `Failed to scan Binance futures altcoins: ${errorMessage}`
                        }
                    ],
                    isError: true
                };
            }
        }
    );
}
