import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { registerTools } from "./src/tools/employee/index.js";
import { registerEmployeeApiTools } from "./src/tools/employee-api/index.js";
import { registerResources } from "./src/resources/resources.js";

const server = new McpServer(
  { name: "internal-data", version: "1.0.0" },
  { capabilities: { tools: {}, resources: {} } },
);

registerTools(server);
registerEmployeeApiTools(server);
registerResources(server);

const transport = new StdioServerTransport();
await server.connect(transport);
