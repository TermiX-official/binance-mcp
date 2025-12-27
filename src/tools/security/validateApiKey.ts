// src/tools/security/validateApiKey.ts
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { spotClient, walletClient } from "../../config/binanceClient.js";

export function registerBinanceValidateApiKey(server: McpServer) {
    server.tool(
        "BinanceValidateApiKey",
        "Validate that the configured Binance API key is valid and working. This checks connectivity and authentication without making any changes to your account.",
        {},
        async ({}) => {
            try {
                // Test API key by getting account information
                const response = await spotClient.restAPI.getAccount();
                const accountData = await response.data();

                // Get API key permissions
                const permissionsResponse = await walletClient.restAPI.getApiKeyPermission();
                const permissions = await permissionsResponse.data();

                // Mask the API key for security
                const apiKey = process.env.BINANCE_API_KEY || "";
                const maskedApiKey = apiKey.length > 8 
                    ? `${apiKey.substring(0, 4)}...${apiKey.substring(apiKey.length - 4)}`
                    : "****";

                const validationResult = {
                    status: "VALID",
                    apiKey: maskedApiKey,
                    accountType: accountData.accountType,
                    canTrade: accountData.canTrade,
                    canWithdraw: accountData.canWithdraw,
                    canDeposit: accountData.canDeposit,
                    permissions: {
                        enableSpotAndMarginTrading: permissions.enableSpotAndMarginTrading,
                        enableFutures: permissions.enableFutures,
                        enableWithdrawals: permissions.enableWithdrawals,
                        enableReading: permissions.enableReading,
                        enableInternalTransfer: permissions.enableInternalTransfer,
                        enableMargin: permissions.enableMargin,
                        permitsUniversalTransfer: permissions.permitsUniversalTransfer
                    },
                    balanceCount: accountData.balances?.length || 0,
                    updateTime: accountData.updateTime,
                    validatedAt: Date.now()
                };

                return {
                    content: [
                        {
                            type: "text",
                            text: `✅ API Key is VALID and authenticated successfully. Account type: ${validationResult.accountType}. Can trade: ${validationResult.canTrade}. Permissions: ${JSON.stringify(validationResult.permissions, null, 2)}. Full validation: ${JSON.stringify(validationResult, null, 2)}`
                        }
                    ]
                };
            } catch (error) {
                const errorMessage = error instanceof Error ? error.message : String(error);
                
                // Provide helpful error messages
                let helpText = "";
                if (errorMessage.includes("401") || errorMessage.includes("authentication")) {
                    helpText = " This usually means your API key or secret is incorrect. Please verify your BINANCE_API_KEY and BINANCE_API_SECRET environment variables.";
                } else if (errorMessage.includes("403") || errorMessage.includes("forbidden")) {
                    helpText = " This usually means your API key doesn't have the required permissions. Please check your API key settings on Binance.";
                } else if (errorMessage.includes("network") || errorMessage.includes("timeout")) {
                    helpText = " This appears to be a network connectivity issue. Please check your internet connection and Binance service status.";
                }

                return {
                    content: [
                        { 
                            type: "text", 
                            text: `❌ API Key validation FAILED: ${errorMessage}${helpText}` 
                        }
                    ],
                    isError: true
                };
            }
        }
    );
}
