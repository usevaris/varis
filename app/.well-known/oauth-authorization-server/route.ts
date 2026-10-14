import { authorisationServerMetadata, METADATA_HEADERS } from "@/lib/oauth/metadata";
import { logOAuthRequest } from "@/lib/oauth/log";

/**
 * Authorisation server metadata (RFC 8414) at
 * /.well-known/oauth-authorization-server. The issuer has no path, so this is
 * the one URL. See lib/oauth/metadata.ts.
 */
export async function GET() {
  logOAuthRequest({ path: "/.well-known/oauth-authorization-server", status: 200 });
  return Response.json(authorisationServerMetadata(), { headers: METADATA_HEADERS });
}
