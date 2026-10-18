// Who may talk to the MCP server: agents, and nobody else, within the "mcp"
// rate limit in lib/rate-limit.ts.
//
// Every request needs Authorization: Bearer with an agent credential: an
// agent key (var_ak_) or an OAuth access token (var_oat_). Both resolve to
// the same AgentActor, so nothing in the tools can tell them apart. Anything
// else, including a valid device token, is a 401 at the HTTP layer, before
// the MCP library sees the request. A 401 is what tells an MCP client to
// (re)authenticate; a tool error would look like a working connection.
//
// Every 401 carries the RFC 9728 challenge,
//   WWW-Authenticate: Bearer resource_metadata="<protected resource metadata>"
// which is how a client such as Claude discovers Varis's authorisation server
// and starts OAuth. When a token was sent, error="invalid_token" says it was
// that token, expired or revoked, that failed. No scope: the only scope,
// offline_access, is not a resource requirement.

import type { AuthInfo } from "@modelcontextprotocol/server";
import { apiError, newRequestId } from "@/lib/api/response";
import { type AgentActor, requireAgent } from "@/lib/supabase/gateway-actor";
import { hitRateLimit, rateLimitedResponse } from "@/lib/rate-limit";
import { MCP_RESOURCE_METADATA_URL, OAUTH_ACCESS_TOKEN_PREFIX } from "@/lib/constants";
import { logOAuthRequest } from "@/lib/oauth/log";

const PATH = "/v1/mcp";

/** The one 401 the MCP server sends, with the challenge that starts OAuth. */
export function mcpUnauthorised(message: string, tokenSent: boolean): Response {
  const response = apiError(401, "unauthorized", message, newRequestId());
  response.headers.set(
    "WWW-Authenticate",
    `Bearer resource_metadata="${MCP_RESOURCE_METADATA_URL}"` +
      (tokenSent ? `, error="invalid_token"` : ""),
  );
  return response;
}

/**
 * Lets a request through only with an agent credential, and hands the agent
 * to the tools as `ctx.http.authInfo.extra.actor`.
 */
export function withAgentCredential(
  handler: (request: Request) => Promise<Response>,
): (request: Request) => Promise<Response> {
  return async (request) => {
    const token = readBearerToken(request.headers);
    const auth = await requireAgent(request.headers, { allowOAuth: true });

    if (!auth.ok) {
      if (auth.status === 500) {
        return apiError(500, "internal_error", auth.message, newRequestId());
      }
      logOAuthRequest({ path: PATH, status: 401, reason: auth.code });
      // requireAgent answers a device token with 403, which is right for the
      // REST gateway. To an MCP client, though, 403 means "authenticated but
      // not allowed this operation", and it will not try another credential.
      // Every credential failure here is a 401.
      return mcpUnauthorised(
        auth.code === "wrong_credential_type"
          ? "The MCP server accepts agent credentials only. Connect with OAuth, or create an agent in the dashboard and send its key."
          : auth.message,
        token !== "",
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

    const response = await handler(request);
    // One line per OAuth-authenticated request; agent-key traffic stays quiet.
    if (token.startsWith(OAUTH_ACCESS_TOKEN_PREFIX)) {
      logOAuthRequest({ path: PATH, status: response.status });
    }
    return response;
  };
}

/** The agent withAgentCredential attached to this tool call. */
export function agentFrom(authInfo: AuthInfo | undefined): AgentActor {
  const actor = authInfo?.extra?.actor as AgentActor | undefined;
  if (actor?.kind !== "agent") {
    // Unreachable while every request passes through withAgentCredential. Throwing
    // rather than guessing keeps a wiring mistake from spending anyone's
    // credits.
    throw new Error("MCP tool called without an authenticated agent");
  }
  return actor;
}

/** The bearer token, or "" when none was sent. */
function readBearerToken(headers: Headers): string {
  return headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim() ?? "";
}
