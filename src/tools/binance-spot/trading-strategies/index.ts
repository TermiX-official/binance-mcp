// src/tools/binance-spot/trading-strategies/index.ts
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerBinanceScheduledTrade } from "./scheduledTrade.js";
import { registerBinanceConditionalOrder } from "./conditionalOrder.js";
import { registerBinanceDCAStrategy } from "./dcaStrategy.js";

export function registerBinanceTradingStrategiesTools(server: McpServer) {
    // Register scheduled trade execution
    registerBinanceScheduledTrade(server);
    
    // Register conditional order based on price triggers
    registerBinanceConditionalOrder(server);
    
    // Register Dollar-Cost Averaging strategy
    registerBinanceDCAStrategy(server);
}
