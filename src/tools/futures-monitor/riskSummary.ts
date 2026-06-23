import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { getFuturesRiskSummary } from "../../services/futures-risk/riskSummary.js";

export function registerBinanceFuturesRiskSummary(server: McpServer) {
    server.tool(
        "binanceFuturesRiskSummary",
        "Summarize local open Binance Futures paper-position risk, leverage exposure, open PnL, and nearest stop/liquidation buffers.",
        {
            symbol: z.string().optional().describe("Optional USD-M futures symbol filter, for example SOLUSDT"),
            liquidationBufferDangerPercent: z.number().optional().describe("Danger threshold for liquidation buffer percent, default: 8")
        },
        async (input) => {
            try {
                const result = await getFuturesRiskSummary(input);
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
                            text: `Failed to summarize Binance futures paper risk: ${errorMessage}`
                        }
                    ],
                    isError: true
                };
            }
        }
    );
}
