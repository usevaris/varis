import {
  MCP_RESOURCE_URL,
  OAUTH_AUTHORIZATION_ENDPOINT,
  OAUTH_ISSUER,
  OAUTH_TOKEN_ENDPOINT,
} from "@/lib/constants";

// The two discovery documents an MCP client reads before it starts OAuth.
//
//   1. The MCP server's 401 points at the protected resource metadata
//      (RFC 9728), which names the authorisation server.
//   2. The client reads the authorisation server metadata (RFC 8414) for the
//      endpoints and what they support.
//
// Claude uses CIMD only when client_id_metadata_document_supported is true
// and token_endpoint_auth_methods_supported includes "none". It uses only the
// first authorisation server listed.

/** RFC 9728. resource must equal the URL the user pastes into their client. */
export function protectedResourceMetadata() {
  return {
    resource: MCP_RESOURCE_URL,
    authorization_servers: [OAUTH_ISSUER],
    bearer_methods_supported: ["header"],
    // No scopes_supported: offline_access is not a resource requirement.
  };
}

/** RFC 8414, with the CIMD and RFC 9207 extensions. */
export function authorisationServerMetadata() {
  return {
    issuer: OAUTH_ISSUER,
    authorization_endpoint: OAUTH_AUTHORIZATION_ENDPOINT,
    token_endpoint: OAUTH_TOKEN_ENDPOINT,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
    scopes_supported: ["offline_access"],
  };
}

/**
 * The paths the protected resource metadata answers at, after
 * /.well-known/oauth-protected-resource: the resource's own path (RFC 9728
 * section 3.1), and the bare well-known URL for clients that try that first.
 */
export function isProtectedResourceMetadataPath(path: readonly string[]): boolean {
  if (path.length === 0) return true;
  return `/${path.join("/")}` === new URL(MCP_RESOURCE_URL).pathname;
}

/** Clients cache discovery for minutes; so may anything in between. */
export const METADATA_HEADERS = { "Cache-Control": "public, max-age=300" };
