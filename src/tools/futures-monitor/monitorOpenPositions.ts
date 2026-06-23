import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { monitorOpenFuturesPositions } from "../../services/futures-monitoring/positionMonitor.js";

export function registerBinanceFuturesMonitorOpenPositions(server: McpServer) {
    server.tool(
        "binanceFuturesMonitorOpenPositions",
        "Refresh Binance USD-M futures market data for persisted open paper positions, evaluate exit rules, and write paper monitor events. Does not place real orders.",
        {
            symbol: z.string().optional().describe("Optional USD-M futures symbol filter, for example SOLUSDT"),
            fundingWarningAbsRate: z.number().optional().describe("Absolute funding rate that triggers a warning, default: 0.0005"),
            liquidationBufferWarningPercent: z.number().optional().describe("Liquidation buffer percent that triggers a warning, default: 8"),
            maxSpreadPercent: z.number().optional().describe("Spread percent that triggers SPREAD_WIDENED, default: 0.12"),
            volumeDecayRelativeVolume: z.number().optional().describe("Relative 5m volume threshold that triggers VOLUME_DECAY, default: 0.35"),
            openInterestDivergencePercent: z.number().optional().describe("Open-interest divergence percent threshold, default: 20"),
            staleDataMaxAgeMs: z.number().int().positive().optional().describe("Maximum market data age before STALE_DATA, default: 600000"),
            maxHoldMinutes: z.number().positive().optional().describe("Maximum paper hold time before TIME_EXIT, default: 240"),
            preferStreamData: z.boolean().optional().describe("Prefer cached WebSocket stream snapshots when a stream manager is available, default: true"),
            streamDataMaxAgeMs: z.number().int().positive().optional().describe("Maximum cached stream age before REST fallback, default: 15000"),
            closeOnStop: z.boolean().optional().describe("Close paper position when stop/invalidation is hit, default: true"),
            closeOnTarget: z.boolean().optional().describe("Close paper position when a target is hit, default: true"),
            closeOnStaleData: z.boolean().optional().describe("Close paper position on STALE_DATA, default: false"),
            closeOnMaxHold: z.boolean().optional().describe("Close paper position on TIME_EXIT, default: true"),
            closeOnSpreadWidening: z.boolean().optional().describe("Close paper position on SPREAD_WIDENED, default: false"),
            closeOnVolumeDecay: z.boolean().optional().describe("Close paper position on VOLUME_DECAY, default: false"),
            closeOnOpenInterestDivergence: z.boolean().optional().describe("Close paper position on OPEN_INTEREST_DIVERGENCE, default: false"),
            maxEventsPerRun: z.number().int().positive().optional().describe("Maximum events to write in one monitor run, default: 250"),
            sendAlerts: z.boolean().optional().describe("Send configured Telegram/Discord/webhook alerts for monitor events, default: true")
        },
        async (input) => {
            try {
                const result = await monitorOpenFuturesPositions(input);
                return {
                    content: [
                        {
                            type: "text",
                            text: JSON.stringify(result, null, 2)
                        }
                    ]
                };
            } catch (error) {
                const errorMessage = error instanceof Error ? error.message : String(error);
                return {
                    content: [
                        {
                            type: "text",
                            text: `Failed to monitor Binance futures paper positions: ${errorMessage}`
                        }
                    ],
                    isError: true
                };
            }
        }
    );
}
