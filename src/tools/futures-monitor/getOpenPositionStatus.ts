import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { FuturesMonitorRepository } from "../../storage/futuresRepositories.js";

export function registerBinanceFuturesGetOpenPositionStatus(server: McpServer) {
    server.tool(
        "binanceFuturesGetOpenPositionStatus",
        "List locally persisted open Binance Futures paper positions, optionally filtered by symbol. Does not query or modify Binance.",
        {
            symbol: z.string().optional().describe("Optional USD-M futures symbol filter, for example SOLUSDT"),
            includeEvents: z.boolean().optional().describe("Include persisted events for each open position, default: false")
        },
        async ({ symbol, includeEvents }) => {
            try {
                const repository = new FuturesMonitorRepository();
                const positions = await repository.listOpenPositions(symbol);
                const positionsWithEvents = includeEvents
                    ? await Promise.all(positions.map(async (position) => ({
                        ...position,
                        events: await repository.getPositionEvents(position.id)
                    })))
                    : positions;

                return {
                    content: [
                        {
                            type: "text",
                            text: JSON.stringify({
                                status: "ok",
                                mode: "paper",
                                count: positionsWithEvents.length,
                                positions: positionsWithEvents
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
                            text: `Failed to get Binance futures paper position status: ${errorMessage}`
                        }
                    ],
                    isError: true
                };
            }
        }
    );
}
