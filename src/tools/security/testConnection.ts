// src/tools/security/testConnection.ts
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { spotClient } from "../../config/binanceClient.js";

export function registerBinanceTestConnection(server: McpServer) {
    server.tool(
        "BinanceTestConnection",
        "Test connectivity to the Binance API and check server time synchronization. This doesn't require authentication.",
        {},
        async ({}) => {
            try {
                const startTime = Date.now();
                
                // Test ping
                const pingResponse = await spotClient.restAPI.ping();
                await pingResponse.data();
                const pingTime = Date.now() - startTime;

                // Get server time
                const timeResponse = await spotClient.restAPI.time();
                const timeData = await timeResponse.data();
                const serverTime = (timeData as any).serverTime;
                const localTime = Date.now();
                const timeDiff = Math.abs(localTime - serverTime);

                const connectionResult = {
                    status: "CONNECTED",
                    pingMs: pingTime,
                    serverTime: serverTime,
                    serverTimeISO: new Date(serverTime).toISOString(),
                    localTime: localTime,
                    localTimeISO: new Date(localTime).toISOString(),
                    timeDifferenceMs: timeDiff,
                    timeSync: timeDiff < 1000 ? "GOOD" : timeDiff < 5000 ? "ACCEPTABLE" : "WARNING",
                    timeSyncNote: timeDiff < 1000 
                        ? "Time synchronization is excellent" 
                        : timeDiff < 5000 
                            ? "Time synchronization is acceptable"
                            : "⚠️ Time difference is significant. This may cause API signature issues. Consider syncing your system clock.",
                    testedAt: localTime
                };

                return {
                    content: [
                        {
                            type: "text",
                            text: `✅ Connection to Binance API successful. Ping: ${connectionResult.pingMs}ms. Time sync: ${connectionResult.timeSync}. ${connectionResult.timeSyncNote}. Connection details: ${JSON.stringify(connectionResult, null, 2)}`
                        }
                    ]
                };
            } catch (error) {
                const errorMessage = error instanceof Error ? error.message : String(error);
                
                let helpText = "";
                if (errorMessage.includes("network") || errorMessage.includes("ENOTFOUND") || errorMessage.includes("timeout")) {
                    helpText = " This appears to be a network connectivity issue. Possible causes: 1) No internet connection, 2) Binance is blocked in your region, 3) Firewall blocking connection, 4) Binance service is down.";
                }

                return {
                    content: [
                        { 
                            type: "text", 
                            text: `❌ Connection test FAILED: ${errorMessage}${helpText}` 
                        }
                    ],
                    isError: true
                };
            }
        }
    );
}
