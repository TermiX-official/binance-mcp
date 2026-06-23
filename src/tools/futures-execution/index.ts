import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerBinanceFuturesCleanupStaleOpenOrders } from "./cleanupStaleOpenOrders.js";
import { registerBinanceFuturesExecuteLiveSignal } from "./executeLiveSignal.js";
import { registerBinanceFuturesExecuteTestnetSignal } from "./executeTestnetSignal.js";
import { registerBinanceFuturesExecutionStatus } from "./executionStatus.js";
import { registerBinanceFuturesExecutionAuditLogs } from "./listExecutionAuditLogs.js";

export function registerBinanceFuturesExecutionTools(server: McpServer) {
    registerBinanceFuturesExecutionStatus(server);
    registerBinanceFuturesExecutionAuditLogs(server);
    registerBinanceFuturesExecuteTestnetSignal(server);
    registerBinanceFuturesExecuteLiveSignal(server);
    registerBinanceFuturesCleanupStaleOpenOrders(server);
}
