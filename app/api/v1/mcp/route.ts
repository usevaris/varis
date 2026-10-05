// The Varis MCP server, served as https://api.usevaris.com/v1/mcp through the /v1
// rewrite in next.config.ts. Streamable HTTP, stateless: no sessions, no SSE
// store, so any instance answers any request.
//
// Two tools, search_services and invoke_service, in ./_lib/tools.ts. Agents
// only, enforced in ./_lib/auth.ts before the MCP library sees the request.

import { createMcpHandler } from "mcp-handler";
import { withAgentKey } from "./_lib/auth";
import { registerVarisTools, SERVER_INSTRUCTIONS } from "./_lib/tools";

const handler = withAgentKey(
  createMcpHandler(registerVarisTools, {
    serverInfo: { name: "varis", version: "1.0.0" },
    instructions: SERVER_INSTRUCTIONS,
  }),
);

export { handler as GET, handler as POST };
