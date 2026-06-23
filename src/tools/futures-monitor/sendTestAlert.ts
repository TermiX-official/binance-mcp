import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { formatTestAlert } from "../../services/alerts/futuresAlertFormatter.js";
import { dispatchFuturesAlert } from "../../services/alerts/futuresAlertService.js";

export function registerBinanceFuturesSendTestAlert(server: McpServer) {
    server.tool(
        "binanceFuturesSendTestAlert",
        "Send a test alert through configured Binance Futures alert destinations and persist delivery results.",
        {
            message: z.string().optional().describe("Optional test alert message")
        },
        async ({ message }) => {
            try {
                const deliveries = await dispatchFuturesAlert(formatTestAlert(message), "test");
                return {
                    content: [
                        {
                            type: "text",
                            text: JSON.stringify({
                                status: "ok",
                                configuredDestinations: deliveries.length,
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
                            text: `Failed to send Binance futures test alert: ${errorMessage}`
                        }
                    ],
                    isError: true
                };
            }
        }
    );
}
