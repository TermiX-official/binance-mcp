import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { getFuturesExecutionStatus } from "../../services/futures-execution/executor.js";

export function registerBinanceFuturesExecutionStatus(server: McpServer) {
    server.tool(
        "binanceFuturesExecutionStatus",
        "Inspect the configured Binance USD-M futures execution mode, credentials, and account balance snapshot. Does not place orders.",
        {},
        async () => {
            try {
                const status = await getFuturesExecutionStatus();
                return {
                    content: [
                        {
                            type: "text",
                            text: JSON.stringify(status, null, 2)
                        }
                    ]
                };
            } catch (error) {
                const errorMessage = error instanceof Error ? error.message : String(error);
                return {
                    content: [
                        {
                            type: "text",
                            text: `Failed to inspect Binance futures execution status: ${errorMessage}`
                        }
                    ],
                    isError: true
                };
            }
        }
    );
}
