import type { CallToolResult } from "@modelcontextprotocol/server";

/** JSON as text for every client, and as structuredContent for those that read it. */
export function jsonResult(body: Record<string, unknown>, isError = false): CallToolResult {
  return {
    content: [{ type: "text", text: JSON.stringify(body) }],
    structuredContent: body,
    ...(isError ? { isError: true } : {}),
  };
}
