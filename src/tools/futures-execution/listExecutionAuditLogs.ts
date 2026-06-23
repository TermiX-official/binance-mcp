import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { FuturesMonitorRepository } from "../../storage/futuresRepositories.js";

export function registerBinanceFuturesExecutionAuditLogs(server: McpServer) {
    server.tool(
        "binanceFuturesExecutionAuditLog",
        "List locally persisted Binance USD-M futures execution audit records, including blocked, started, failed, and successful testnet or live execution attempts, plus order reconciliation runs.",
        {
            mode: z.enum(["testnet", "live", "disabled"]).optional().describe("Optional execution mode filter"),
            symbol: z.string().optional().describe("Optional futures symbol filter, for example SOLUSDT"),
            positionId: z.string().optional().describe("Optional paper position ID filter"),
            outcome: z.enum(["STARTED", "SUCCEEDED", "FAILED", "BLOCKED"]).optional().describe("Optional execution outcome filter"),
            limit: z.number().int().positive().max(100).optional().describe("Maximum number of audit records to return, default: 25")
        },
        async ({ mode, symbol, positionId, outcome, limit }) => {
            try {
                const repository = new FuturesMonitorRepository();
                const logs = await repository.listExecutionAuditLogs({
                    mode,
                    symbol,
                    positionId,
                    outcome,
                    limit: limit ?? 25
                });

                return {
                    content: [
                        {
                            type: "text",
                            text: JSON.stringify({
                                count: logs.length,
                                logs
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
                            text: `Failed to list Binance futures execution audit logs: ${errorMessage}`
                        }
                    ],
                    isError: true
                };
            }
        }
    );
}
