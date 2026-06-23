import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerBinanceFuturesAnalyzeSymbol } from "./analyzeSymbol.js";
import { registerBinanceFuturesCloseSignal } from "./closeSignal.js";
import { registerBinanceFuturesGetAlertDeliveries } from "./getAlertDeliveries.js";
import { registerBinanceFuturesGetOpenPositionStatus } from "./getOpenPositionStatus.js";
import { registerBinanceFuturesMonitorOpenPositions } from "./monitorOpenPositions.js";
import { registerBinanceFuturesPaperPerformance } from "./paperPerformance.js";
import { registerBinanceFuturesPublishEntrySignal } from "./publishEntrySignal.js";
import { registerBinanceFuturesRiskSummary } from "./riskSummary.js";
import { registerBinanceFuturesScanAltcoins } from "./scanAltcoins.js";
import { registerBinanceFuturesSendTestAlert } from "./sendTestAlert.js";

export function registerBinanceFuturesMonitorTools(server: McpServer) {
    registerBinanceFuturesScanAltcoins(server);
    registerBinanceFuturesAnalyzeSymbol(server);
    registerBinanceFuturesPublishEntrySignal(server);
    registerBinanceFuturesGetOpenPositionStatus(server);
    registerBinanceFuturesMonitorOpenPositions(server);
    registerBinanceFuturesPaperPerformance(server);
    registerBinanceFuturesCloseSignal(server);
    registerBinanceFuturesRiskSummary(server);
    registerBinanceFuturesSendTestAlert(server);
    registerBinanceFuturesGetAlertDeliveries(server);
}
