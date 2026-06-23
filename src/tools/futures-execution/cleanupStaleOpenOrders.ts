import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { cleanupStaleFuturesOpenOrders } from "../../services/futures-execution/orderMaintenance.js";

export function registerBinanceFuturesCleanupStaleOpenOrders(server: McpServer) {
    server.tool(
        "binanceFuturesCleanupStaleOpenOrders",
        "List and cancel Binance USD-M futures open orders that are stale or orphaned. Orders are canceled when they exceed the configured maximum age or when a live position has already been closed and only protection orders remain.",
        {
            symbol: z.string().optional().describe("Optional USD-M futures symbol filter, for example SOLUSDT"),
            maxOrderAgeMs: z.number().int().positive().optional().describe("Maximum open-order age before cancellation, default: 86400000"),
            cancelOrphanedProtectionOrders: z.boolean().optional().describe("Cancel stop-market and take-profit-market orders when the live position is already closed, default: true")
        },
        async ({ symbol, maxOrderAgeMs, cancelOrphanedProtectionOrders }) => {
            try {
                const result = await cleanupStaleFuturesOpenOrders({
                    symbol,
                    maxOrderAgeMs,
                    cancelOrphanedProtectionOrders
                });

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
                            text: `Failed to reconcile Binance futures open orders: ${errorMessage}`
                        }
                    ],
                    isError: true
                };
            }
        }
    );
}
