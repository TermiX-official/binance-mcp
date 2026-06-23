import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { FuturesMonitorRepository } from "../../storage/futuresRepositories.js";

export function registerBinanceFuturesGetAlertDeliveries(server: McpServer) {
    server.tool(
        "binanceFuturesGetAlertDeliveries",
        "List locally persisted Binance Futures alert delivery attempts, optionally filtered by symbol.",
        {
            symbol: z.string().optional().describe("Optional USD-M futures symbol filter, for example SOLUSDT")
        },
        async ({ symbol }) => {
            try {
                const repository = new FuturesMonitorRepository();
                const deliveries = await repository.listAlertDeliveries(symbol);
                return {
                    content: [
                        {
                            type: "text",
                            text: JSON.stringify({
                                status: "ok",
                                count: deliveries.length,
                                deliveries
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
                            text: `Failed to list Binance futures alert deliveries: ${errorMessage}`
                        }
                    ],
                    isError: true
                };
            }
        }
    );
}
