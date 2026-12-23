import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { resolveConfig } from "./config.js";
import { createShelfMcpServer } from "./mcp.js";

async function main(): Promise<void> {
  const config = resolveConfig(process.argv.slice(2));
  const server = createShelfMcpServer(config);
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("plugin-shelf MCP server failed to start:", err);
  process.exit(1);
});
