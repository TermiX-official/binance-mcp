// src/tools/binance-spot/trading-strategies/scheduledTrade.ts
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { spotClient } from "../../../config/binanceClient.js";
import { secureLogger } from "../../../utils/secureLogger.js";
import { SchedulerPersistence } from "../../../scheduler/persistence.js";
import { ScheduledOperation } from "../../../scheduler/types.js";

export function registerBinanceScheduledTrade(server: McpServer) {
    server.tool(
        "BinanceScheduledTrade",
        "Schedule a trade to be executed at a specific time. Useful for executing trades during optimal market conditions or specific events. Returns a schedule ID that can be used to cancel the scheduled trade.",
        {
            symbol: z.string().describe("Trading pair symbol (e.g., BTCUSDT)"),
            side: z.enum(["BUY", "SELL"]).describe("Order side"),
            quantity: z.number().optional().describe("Quantity of base asset to trade"),
            quoteOrderQty: z.number().optional().describe("Amount in quote currency (use either quantity or quoteOrderQty)"),
            executeAt: z.number().describe("Unix timestamp (milliseconds) when the trade should be executed"),
            strategy: z.enum(["MARKET", "TWAP"]).optional().describe("Execution strategy: MARKET for immediate execution or TWAP for gradual execution. Default: MARKET"),
            twapDuration: z.number().optional().describe("TWAP duration in seconds (only if strategy is TWAP). Range: [300, 86400]")
        },
        async ({ symbol, side, quantity, quoteOrderQty, executeAt, strategy = "MARKET", twapDuration }) => {
            try {
                // Validate inputs
                if (!quantity && !quoteOrderQty) {
                    return {
                        content: [
                            { type: "text", text: "Error: Must specify either quantity or quoteOrderQty" }
                        ],
                        isError: true
                    };
                }

                if (strategy === "TWAP" && !twapDuration) {
                    return {
                        content: [
                            { type: "text", text: "Error: twapDuration is required when strategy is TWAP" }
                        ],
                        isError: true
                    };
                }

                const now = Date.now();
                if (executeAt <= now) {
                    return {
                        content: [
                            { type: "text", text: "Error: executeAt must be a future timestamp" }
                        ],
                        isError: true
                    };
                }

                // Log the scheduled trade
                secureLogger.logTradeOperation({ 
                    symbol, 
                    side, 
                    orderType: `SCHEDULED_${strategy}`, 
                    quantity: quantity || quoteOrderQty
                });

                const scheduleId = `SCHED_${Date.now()}_${Math.random().toString(36).substring(7)}`;
                
                const operation: ScheduledOperation = {
                    id: scheduleId,
                    type: 'TRADE',
                    status: 'PENDING',
                    createdAt: now,
                    executeAt,
                    data: {
                        symbol,
                        side,
                        quantity,
                        quoteOrderQty,
                        strategy,
                        twapDuration
                    }
                };

                // Save to persistent storage
                const persistence = new SchedulerPersistence();
                persistence.addScheduledOperation(operation);

                return {
                    content: [
                        {
                            type: "text",
                            text: `✅ Trade scheduled successfully!\n\nSchedule ID: ${scheduleId}\nSymbol: ${symbol}\nSide: ${side}\nAmount: ${quantity || quoteOrderQty}\nExecution time: ${new Date(executeAt).toISOString()}\nStrategy: ${strategy}\nStatus: The scheduler will automatically execute this trade at the specified time.\n\nOperation saved to persistent storage.`
                        }
                    ]
                };
            } catch (error) {
                const errorMessage = error instanceof Error ? error.message : String(error);
                return {
                    content: [
                        { type: "text", text: `Failed to schedule trade: ${errorMessage}` }
                    ],
                    isError: true
                };
            }
        }
    );
}
