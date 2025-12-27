// src/tools/scheduler/getSchedulerStatus.ts
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { globalScheduler } from "../../scheduler/scheduler.js";
import { SchedulerPersistence } from "../../scheduler/persistence.js";

export function registerGetSchedulerStatus(server: McpServer) {
    server.tool(
        "GetSchedulerStatus",
        "Get the current status of the trading scheduler, including pending operations, active DCA strategies, and execution history.",
        {},
        async () => {
            try {
                const status = globalScheduler.getStatus();
                const persistence = new SchedulerPersistence();
                const state = persistence.getState();

                const pendingOps = state.scheduledOperations.filter(op => op.status === 'PENDING');
                const executedOps = state.scheduledOperations.filter(op => op.status === 'EXECUTED');
                const failedOps = state.scheduledOperations.filter(op => op.status === 'FAILED');
                const activeDCA = state.dcaSchedules.filter(s => s.status === 'ACTIVE');

                let response = `📊 TRADING SCHEDULER STATUS\n\n`;
                response += `Running: ${status.running ? '✅ YES' : '❌ NO'}\n`;
                response += `Last Check: ${new Date(status.lastCheck).toLocaleString()}\n\n`;
                
                response += `📋 OPERATIONS SUMMARY:\n`;
                response += `- Total operations: ${state.scheduledOperations.length}\n`;
                response += `- Pending: ${pendingOps.length}\n`;
                response += `- Executed: ${executedOps.length}\n`;
                response += `- Failed: ${failedOps.length}\n\n`;

                response += `🔄 DCA STRATEGIES:\n`;
                response += `- Active strategies: ${activeDCA.length}\n`;
                response += `- Total strategies: ${state.dcaSchedules.length}\n\n`;

                if (pendingOps.length > 0) {
                    response += `⏳ PENDING OPERATIONS:\n`;
                    pendingOps.forEach(op => {
                        response += `\n- ID: ${op.id}\n`;
                        response += `  Type: ${op.type}\n`;
                        response += `  Execute at: ${new Date(op.executeAt).toLocaleString()}\n`;
                        if (op.data.symbol) response += `  Symbol: ${op.data.symbol}\n`;
                        if (op.data.side) response += `  Side: ${op.data.side}\n`;
                    });
                    response += `\n`;
                }

                if (activeDCA.length > 0) {
                    response += `🎯 ACTIVE DCA STRATEGIES:\n`;
                    activeDCA.forEach(dca => {
                        response += `\n- Strategy ID: ${dca.strategyId}\n`;
                        response += `  Symbol: ${dca.symbol}\n`;
                        response += `  Amount per interval: ${dca.amountPerInterval}\n`;
                        response += `  Interval: ${dca.intervalHours} hours\n`;
                        response += `  Progress: ${dca.completedIntervals}/${dca.totalIntervals}\n`;
                        response += `  Next execution: ${new Date(dca.nextExecutionAt).toLocaleString()}\n`;
                    });
                }

                return {
                    content: [
                        { type: "text", text: response }
                    ]
                };
            } catch (error) {
                const errorMessage = error instanceof Error ? error.message : String(error);
                return {
                    content: [
                        { type: "text", text: `Failed to get scheduler status: ${errorMessage}` }
                    ],
                    isError: true
                };
            }
        }
    );
}
