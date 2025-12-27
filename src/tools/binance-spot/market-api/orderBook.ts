// src/tools/binance-spot/market-api/orderBook.ts
// Alias for BinanceDepth to match README documentation
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { spotClient } from "../../../config/binanceClient.js";

export function registerBinanceOrderBook(server: McpServer) {
    server.tool(
        "BinanceOrderBook",
        "Get the current order book (market depth) for a specified trading pair. Shows available buy and sell orders up to 50 levels deep. This is an alias for BinanceDepth.",
        {
            symbol: z.string().describe("Trading pair symbol (e.g., BTCUSDT)"),
            limit: z.number().optional().describe("Depth of the order book. Default: 100, Max: 5000")
        },
        async ({ symbol, limit = 100 }) => {
            try {
                const params: any = { symbol, limit };
                
                const response = await spotClient.restAPI.depth(params);
                const data = await response.data();

                return {
                    content: [
                        {
                            type: "text",
                            text: `Retrieved order book for ${symbol}. Total bids: ${data.bids?.length || 0}, Total asks: ${data.asks?.length || 0}. Order book data: ${JSON.stringify(data)}`
                        }
                    ]
                };
            } catch (error) {
                const errorMessage = error instanceof Error ? error.message : String(error);
                return {
                    content: [
                        { type: "text", text: `Failed to retrieve order book: ${errorMessage}` }
                    ],
                    isError: true
                };
            }
        }
    );
}
