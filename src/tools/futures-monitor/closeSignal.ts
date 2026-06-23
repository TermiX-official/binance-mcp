import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { closeFuturesPaperPosition } from "../../services/futures-risk/manualClose.js";

export function registerBinanceFuturesCloseSignal(server: McpServer) {
    server.tool(
        "binanceFuturesCloseSignal",
        "Manually close an open Binance Futures paper position, calculate PnL, write a CLOSED event, and optionally send alerts. Does not place real orders.",
        {
            positionId: z.string().describe("Open paper position id to close"),
            reason: z.string().describe("Manual close reason"),
            price: z.number().optional().describe("Optional last/close price. If omitted, current Binance Futures ticker is used."),
            markPrice: z.number().optional().describe("Optional mark price for PnL calculation. If omitted, current Binance Futures mark price is used."),
            sendAlerts: z.boolean().optional().describe("Send configured close alert, default: true")
        },
        async (input) => {
            try {
                const result = await closeFuturesPaperPosition(input);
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
                            text: `Failed to close Binance futures paper position: ${errorMessage}`
                        }
                    ],
                    isError: true
                };
            }
        }
    );
}
