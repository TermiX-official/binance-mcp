// src/tools/binance-spot/trading-strategies/dcaStrategy.ts
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { spotClient } from "../../../config/binanceClient.js";
import { secureLogger } from "../../../utils/secureLogger.js";
import { SchedulerPersistence } from "../../../scheduler/persistence.js";
import { DCASchedule } from "../../../scheduler/types.js";

export function registerBinanceDCAStrategy(server: McpServer) {
    server.tool(
        "BinanceDCAStrategy",
        "Set up a Dollar-Cost Averaging (DCA) strategy that buys a fixed amount at regular intervals. This helps reduce the impact of volatility by spreading purchases over time. Returns a strategy ID that can be used to track or cancel the DCA plan.",
        {
            symbol: z.string().describe("Trading pair symbol (e.g., BTCUSDT)"),
            amountPerInterval: z.number().describe("Amount in quote currency to buy each interval (e.g., 100 USDT)"),
            intervalHours: z.number().describe("Hours between each purchase (e.g., 24 for daily, 168 for weekly)"),
            totalIntervals: z.number().describe("Total number of purchases to make"),
            startAt: z.number().optional().describe("Unix timestamp (milliseconds) when to start. Default: now"),
            useAvailableBalance: z.boolean().optional().describe("If true, uses actual available balance instead of specified amount. Default: false")
        },
        async ({ symbol, amountPerInterval, intervalHours, totalIntervals, startAt, useAvailableBalance = false }) => {
            try {
                // Validate inputs
                if (amountPerInterval <= 0) {
                    return {
                        content: [
                            { type: "text", text: "Error: amountPerInterval must be greater than 0" }
                        ],
                        isError: true
                    };
                }

                if (intervalHours < 1) {
                    return {
                        content: [
                            { type: "text", text: "Error: intervalHours must be at least 1 hour" }
                        ],
                        isError: true
                    };
                }

                if (totalIntervals < 1 || totalIntervals > 1000) {
                    return {
                        content: [
                            { type: "text", text: "Error: totalIntervals must be between 1 and 1000" }
                        ],
                        isError: true
                    };
                }

                const now = Date.now();
                const effectiveStartAt = startAt || now;

                if (effectiveStartAt < now - 60000) { // Allow 1 minute in the past for clock skew
                    return {
                        content: [
                            { type: "text", text: "Error: startAt cannot be in the past" }
                        ],
                        isError: true
                    };
                }

                // Get current price for estimation
                const priceResponse = await spotClient.restAPI.ticker24hr({ symbol });
                const priceData = await priceResponse.data();
                const currentPrice = parseFloat((priceData as any).lastPrice);

                // Calculate DCA schedule
                const schedule = [];
                const intervalMs = intervalHours * 60 * 60 * 1000;
                let executionTime = effectiveStartAt;

                for (let i = 0; i < totalIntervals; i++) {
                    schedule.push({
                        interval: i + 1,
                        executeAt: executionTime,
                        executeAtISO: new Date(executionTime).toISOString(),
                        amount: amountPerInterval,
                        estimatedQuantity: (amountPerInterval / currentPrice).toFixed(8)
                    });
                    executionTime += intervalMs;
                }

                // Log the DCA strategy
                secureLogger.logTradeOperation({ 
                    symbol, 
                    side: "BUY", 
                    orderType: "DCA_STRATEGY", 
                    quantity: amountPerInterval
                });

                const strategyId = `DCA_${Date.now()}_${Math.random().toString(36).substring(7)}`;
                const totalInvestment = amountPerInterval * totalIntervals;

                const dcaSchedule: DCASchedule = {
                    strategyId,
                    symbol,
                    amountPerInterval,
                    intervalHours,
                    totalIntervals,
                    completedIntervals: 0,
                    nextExecutionAt: effectiveStartAt,
                    status: 'ACTIVE',
                    createdAt: now,
                    operations: []
                };

                // Save to persistent storage
                const persistence = new SchedulerPersistence();
                persistence.addDCASchedule(dcaSchedule);

                return {
                    content: [
                        {
                            type: "text",
                            text: `✅ DCA Strategy created successfully!\n\nStrategy ID: ${strategyId}\nSymbol: ${symbol}\nAmount per interval: ${amountPerInterval}\nInterval: Every ${intervalHours} hours\nTotal intervals: ${totalIntervals}\nTotal investment: ${totalInvestment}\nFirst execution: ${new Date(effectiveStartAt).toISOString()}\nLast execution: ${new Date(executionTime - intervalMs).toISOString()}\nDuration: ${(intervalHours * totalIntervals / 24).toFixed(1)} days\nCurrent price: ${currentPrice}\n\nThe scheduler will automatically execute purchases at each interval.`
                        }
                    ]
                };
            } catch (error) {
                const errorMessage = error instanceof Error ? error.message : String(error);
                return {
                    content: [
                        { type: "text", text: `Failed to create DCA strategy: ${errorMessage}` }
                    ],
                    isError: true
                };
            }
        }
    );
}
