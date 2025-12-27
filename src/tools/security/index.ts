// src/tools/security/index.ts
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerBinanceValidateApiKey } from "./validateApiKey.js";
import { registerBinanceTestConnection } from "./testConnection.js";
import { registerBinanceApiKeyPermissions } from "./apiKeyPermissions.js";

export function registerBinanceSecurityTools(server: McpServer) {
    // Register API key validation
    registerBinanceValidateApiKey(server);
    
    // Register connection test
    registerBinanceTestConnection(server);
    
    // Register API key permissions check
    registerBinanceApiKeyPermissions(server);
}
