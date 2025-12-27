// src/tools/scheduler/index.ts
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerGetSchedulerStatus } from "./getSchedulerStatus.js";

export function registerSchedulerTools(server: McpServer) {
    registerGetSchedulerStatus(server);
}
