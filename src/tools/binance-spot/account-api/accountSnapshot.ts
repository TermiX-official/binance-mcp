// src/tools/binance-spot/account-api/accountSnapshot.ts
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { walletClient } from "../../../config/binanceClient.js";
import { spotClient } from "../../../config/binanceClient.js";

export function registerBinanceAccountSnapshot(server: McpServer) {
    server.tool(
        "BinanceAccountSnapshot",
        "Get a daily account snapshot (Spot/Margin/Futures). Returns balance snapshots for the last 30 days including BTC valuation and current BTC price.",
        {
            type: z.enum(["SPOT", "MARGIN", "FUTURES"]).describe("Account type: SPOT, MARGIN, or FUTURES"),
            limit: z.number().optional().describe("Number of days to retrieve (min 7, max 30). Default: 7"),
            recvWindow: z.number().optional().describe("The value cannot be greater than 60000")
        },
        async ({ type, limit, recvWindow }) => {
            try {
                const params: any = { type };
                if (limit !== undefined) params.limit = limit;
                if (recvWindow !== undefined) params.recvWindow = recvWindow;

                const response = await walletClient.restAPI.dailyAccountSnapshot(params);
                const accountSnapshot = await response.data();

                // Get current user asset info with BTC valuation
                const userAssetResponse = await walletClient.restAPI.userAsset({ needBtcValuation: true });
                const userAsset = await userAssetResponse.data();

                if (userAsset && userAsset.length > 0) {
                    const balances = userAsset.map((item: any) => ({
                        asset: item.asset,
                        free: item.free,
                        locked: item.locked
                    }));
                    const totalAssetOfBtc = userAsset
                        .reduce((sum: number, item: any) => sum + parseFloat(item.btcValuation || "0"), 0)
                        .toFixed(20)
                        .replace(/\.?0+$/, "");

                    // Add current snapshot to the list
                    (accountSnapshot as any).snapshotVos.push({
                        type: type.toLowerCase(),
                        updateTime: Date.now(),
                        data: {
                            totalAssetOfBtc,
                            balances,
                        }
                    });
                }

                // Get current BTC price
                const btcPriceResponse = await spotClient.restAPI.ticker24hr({ symbol: "BTCUSDT" });
                const btcPrice = await btcPriceResponse.data();

                return {
                    content: [
                        {
                            type: "text" as const,
                            text: `Retrieved account snapshot successfully. Data: ${JSON.stringify(accountSnapshot)}`
                        },
                        {
                            type: "text" as const,
                            text: `Current BTC price: ${JSON.stringify(btcPrice)}`
                        }
                    ]
                };
            } catch (error) {
                const errorMessage = error instanceof Error ? error.message : String(error);
                return {
                    content: [
                        { type: "text" as const, text: `Failed to retrieve account snapshot: ${errorMessage}` }
                    ],
                    isError: true
                };
            }
        }
    );
}
