// src/tools/security/apiKeyPermissions.ts
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { walletClient } from "../../config/binanceClient.js";

export function registerBinanceApiKeyPermissions(server: McpServer) {
    server.tool(
        "BinanceApiKeyPermissions",
        "Get detailed information about your API key's permissions and restrictions. This helps you understand what operations are allowed with your current API key configuration.",
        {},
        async ({}) => {
            try {
                // Get API key permissions
                const response = await walletClient.restAPI.getApiKeyPermission();
                const permissions = await response.data();

                // Mask the API key for security
                const apiKey = process.env.BINANCE_API_KEY || "";
                const maskedApiKey = apiKey.length > 8 
                    ? `${apiKey.substring(0, 4)}...${apiKey.substring(apiKey.length - 4)}`
                    : "****";

                const permissionDetails = {
                    apiKey: maskedApiKey,
                    permissions: {
                        reading: {
                            enabled: permissions.enableReading,
                            description: "Allows reading account information, balances, and order history"
                        },
                        spotAndMarginTrading: {
                            enabled: permissions.enableSpotAndMarginTrading,
                            description: "Allows placing orders on spot and margin markets"
                        },
                        futures: {
                            enabled: permissions.enableFutures,
                            description: "Allows trading on futures markets"
                        },
                        withdrawals: {
                            enabled: permissions.enableWithdrawals,
                            description: "Allows withdrawing funds from your account",
                            warning: permissions.enableWithdrawals ? "⚠️ CAUTION: Withdrawals are enabled. Keep your API key secure!" : null
                        },
                        internalTransfer: {
                            enabled: permissions.enableInternalTransfer,
                            description: "Allows transfers between your own Binance accounts"
                        },
                        margin: {
                            enabled: permissions.enableMargin,
                            description: "Allows margin trading operations"
                        },
                        universalTransfer: {
                            enabled: permissions.permitsUniversalTransfer,
                            description: "Allows universal transfers between different account types"
                        }
                    },
                    ipRestrictions: permissions.ipRestrict 
                        ? "IP restrictions are ENABLED (recommended for security)"
                        : "⚠️ IP restrictions are DISABLED. Consider enabling IP whitelist for better security.",
                    createTime: permissions.createTime,
                    queriedAt: Date.now()
                };

                // Security recommendations
                const recommendations = [];
                if (!permissions.ipRestrict) {
                    recommendations.push("Enable IP whitelist restrictions for enhanced security");
                }
                if (permissions.enableWithdrawals) {
                    recommendations.push("Consider disabling withdrawals if not needed for your use case");
                }
                if (permissions.enableFutures && !permissions.enableSpotAndMarginTrading) {
                    recommendations.push("Futures trading is enabled. Ensure you understand the risks");
                }

                return {
                    content: [
                        {
                            type: "text",
                            text: `API Key Permissions Retrieved. ${recommendations.length > 0 ? `\n\n🔒 Security Recommendations:\n${recommendations.map((r, i) => `${i + 1}. ${r}`).join('\n')}` : ''}\n\nPermission Details: ${JSON.stringify(permissionDetails, null, 2)}`
                        }
                    ]
                };
            } catch (error) {
                const errorMessage = error instanceof Error ? error.message : String(error);
                return {
                    content: [
                        { 
                            type: "text", 
                            text: `Failed to retrieve API key permissions: ${errorMessage}` 
                        }
                    ],
                    isError: true
                };
            }
        }
    );
}
