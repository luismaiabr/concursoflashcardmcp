import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

import { createBackend } from "./backend.js";
import { loadConfig } from "./config.js";
import { createMcpServer } from "./mcp.js";

await createMcpServer(createBackend(loadConfig())).connect(new StdioServerTransport());
