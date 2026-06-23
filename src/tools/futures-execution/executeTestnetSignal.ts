import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { executeFuturesTestnetPosition } from "../../services/futures-execution/executor.js";

export function registerBinanceFuturesExecuteTestnetSignal(server: McpServer) {
    server.tool(
        "binanceFuturesExecuteTestnetSignal",
        "Execute an open paper futures position on Binance USD-M testnet using the persisted paper signal, isolated margin, and protective stop/take-profit orders. Live execution remains disabled until explicitly enabled in the environment.",
        {
            positionId: z.string().describe("Open paper position ID to execute on futures testnet"),
            marginUsd: z.number().positive().describe("USDT margin to allocate to the testnet position"),
            leverage: z.number().int().positive().optional().describe("Optional leverage override, capped by the paper signal recommendation"),
            placeProtectionOrders: z.boolean().optional().describe("Place stop-market and take-profit-market protection orders, default: true"),
            stopPrice: z.number().positive().optional().describe("Override the stop price, default: paper invalidation price"),
            takeProfitPrice: z.number().positive().optional().describe("Override the take-profit price, default: paper target 1")
        },
        async ({ positionId, marginUsd, leverage, placeProtectionOrders, stopPrice, takeProfitPrice }) => {
            try {
                const result = await executeFuturesTestnetPosition({
                    positionId,
                    marginUsd,
                    leverage,
                    placeProtectionOrders,
                    stopPrice,
                    takeProfitPrice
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
                            text: `Failed to execute Binance futures testnet position: ${errorMessage}`
                        }
                    ],
                    isError: true
                };
            }
        }
    );
}
