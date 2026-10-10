// Who may talk to the MCP server: agents, and nobody else, within the "mcp"
// rate limit in lib/rate-limit.ts.
//
// Every request needs Authorization: Bearer with an agent credential. Anything
// else, including a valid device token, is a 401 at the HTTP layer, before
// the MCP library sees the request. A 401 is what tells an MCP client to
// (re)authenticate; a tool error would look like a working connection.
//
// Weekend 7 adds OAuth. mcpUnauthorised gains the RFC 9728 header,
//   WWW-Authenticate: Bearer resource_metadata="..."
// and OAuth access tokens resolve to the same AgentActor through
// resolveAgentOrDeveloper, so nothing in the tools changes.

import type { AuthInfo } from "@modelcontextprotocol/server";
import { apiError, newRequestId } from "@/lib/api/response";
import { type AgentActor, requireAgent } from "@/lib/supabase/gateway-actor";
import { hitRateLimit, rateLimitedResponse } from "@/lib/rate-limit";

/** The one 401 the MCP server sends. */
export function mcpUnauthorised(message: string): Response {
  return apiError(401, "unauthorized", message, newRequestId());
}

/**
 * Lets a request through only with an agent credential, and hands the agent
 * to the tools as `ctx.http.authInfo.extra.actor`.
 */
export function withAgentKey(
  handler: (request: Request) => Promise<Response>,
): (request: Request) => Promise<Response> {
  return async (request) => {
    const auth = await requireAgent(request.headers);

    if (!auth.ok) {
      if (auth.status === 500) {
        return apiError(500, "internal_error", auth.message, newRequestId());
      }
      // requireAgent answers a device token with 403, which is right for the
      // REST gateway. To an MCP client, though, 403 means "authenticated but
      // not allowed this operation", and it will not try another credential.
      // Every credential failure here is a 401.
      return mcpUnauthorised(
        auth.code === "wrong_credential_type"
          ? "The MCP server accepts agent keys only. Create an agent in the dashboard and send its key."
          : auth.message,
      );
    }

    // Per agent, on every MCP request: listing tools, searching, invoking.
    const limit = await hitRateLimit("mcp", auth.actor.agentId);
    if (!limit.allowed) {
      return rateLimitedResponse(newRequestId(), limit.retryAfterSeconds);
    }

    // mcp-handler passes request.auth to the SDK as the call's authInfo.
    request.auth = {
      token: readBearerToken(request.headers),
      clientId: auth.actor.agentId,
      scopes: [],
      extra: { actor: auth.actor },
    } satisfies AuthInfo;

    return handler(request);
  };
}

/** The agent withAgentKey attached to this tool call. */
export function agentFrom(authInfo: AuthInfo | undefined): AgentActor {
  const actor = authInfo?.extra?.actor as AgentActor | undefined;
  if (actor?.kind !== "agent") {
    // Unreachable while every request passes through withAgentKey. Throwing
    // rather than guessing keeps a wiring mistake from spending anyone's
    // credits.
    throw new Error("MCP tool called without an authenticated agent");
  }
  return actor;
}

/** requireAgent has already accepted the header, so the token is present. */
function readBearerToken(headers: Headers): string {
  return headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim() ?? "";
}
