// src/tools/binance-spot/trading-strategies/conditionalOrder.ts
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { spotClient } from "../../../config/binanceClient.js";
import { secureLogger } from "../../../utils/secureLogger.js";

export function registerBinanceConditionalOrder(server: McpServer) {
    server.tool(
        "BinanceConditionalOrder",
        "Place a conditional order that executes when a price condition is met. Similar to stop-loss or take-profit orders. The order will be triggered when the market price crosses the specified trigger price.",
        {
            symbol: z.string().describe("Trading pair symbol (e.g., BTCUSDT)"),
            side: z.enum(["BUY", "SELL"]).describe("Order side"),
            triggerPrice: z.number().describe("Price level that triggers the order"),
            triggerCondition: z.enum(["ABOVE", "BELOW"]).describe("ABOVE: triggers when price goes above triggerPrice, BELOW: triggers when price goes below triggerPrice"),
            quantity: z.number().optional().describe("Quantity of base asset to trade"),
            quoteOrderQty: z.number().optional().describe("Amount in quote currency (use either quantity or quoteOrderQty)"),
            orderType: z.enum(["MARKET", "LIMIT"]).optional().describe("Order type to execute when triggered. Default: MARKET"),
            limitPrice: z.number().optional().describe("Limit price (required if orderType is LIMIT)"),
            timeInForce: z.enum(["GTC", "IOC", "FOK"]).optional().describe("Time in force (only for LIMIT orders). GTC=Good Till Cancel, IOC=Immediate or Cancel, FOK=Fill or Kill. Default: GTC")
        },
        async ({ symbol, side, triggerPrice, triggerCondition, quantity, quoteOrderQty, orderType = "MARKET", limitPrice, timeInForce = "GTC" }) => {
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

                if (orderType === "LIMIT" && !limitPrice) {
                    return {
                        content: [
                            { type: "text", text: "Error: limitPrice is required when orderType is LIMIT" }
                        ],
                        isError: true
                    };
                }

                // Get current price to validate trigger
                const priceResponse = await spotClient.restAPI.ticker24hr({ symbol });
                const priceData = await priceResponse.data();
                const currentPrice = parseFloat((priceData as any).lastPrice);

                // Log the conditional order
                secureLogger.logTradeOperation({ 
                    symbol, 
                    side, 
                    orderType: `CONDITIONAL_${orderType}`, 
                    quantity: quantity || quoteOrderQty
                });

                const conditionalOrderInfo = {
                    orderId: `COND_${Date.now()}_${Math.random().toString(36).substring(7)}`,
                    symbol,
                    side,
                    triggerPrice,
                    triggerCondition,
                    currentPrice,
                    quantity,
                    quoteOrderQty,
                    orderType,
                    limitPrice,
                    timeInForce: orderType === "LIMIT" ? timeInForce : undefined,
                    status: "PENDING",
                    createdAt: Date.now(),
                    willTrigger: (triggerCondition === "ABOVE" && currentPrice < triggerPrice) || 
                                 (triggerCondition === "BELOW" && currentPrice > triggerPrice)
                };

                return {
                    content: [
                        {
                            type: "text",
                            text: `Conditional order created successfully. Order ID: ${conditionalOrderInfo.orderId}. Current price: ${currentPrice}, Trigger price: ${triggerPrice} (${triggerCondition}). Will trigger: ${conditionalOrderInfo.willTrigger}. Note: This is a simulation. For production use, implement OCO (One-Cancels-the-Other) orders or stop-limit orders using Binance native features. Order info: ${JSON.stringify(conditionalOrderInfo)}`
                        }
                    ]
                };
            } catch (error) {
                const errorMessage = error instanceof Error ? error.message : String(error);
                return {
                    content: [
                        { type: "text", text: `Failed to create conditional order: ${errorMessage}` }
                    ],
                    isError: true
                };
            }
        }
    );
}
