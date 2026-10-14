import {
  isProtectedResourceMetadataPath,
  METADATA_HEADERS,
  protectedResourceMetadata,
} from "@/lib/oauth/metadata";
import { logOAuthRequest } from "@/lib/oauth/log";

/**
 * Protected resource metadata (RFC 9728) for the MCP server, at
 * /.well-known/oauth-protected-resource/v1/mcp (/api/v1/mcp locally) and at
 * the bare /.well-known/oauth-protected-resource. Lives at the root, so it
 * answers on the API host without a rewrite. See lib/oauth/metadata.ts.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ path?: string[] }> },
) {
  const { path = [] } = await params;
  const wellKnownPath = `/.well-known/oauth-protected-resource${
    path.length ? `/${path.join("/")}` : ""
  }`;

  if (!isProtectedResourceMetadataPath(path)) {
    logOAuthRequest({ path: wellKnownPath, status: 404 });
    return Response.json({ error: "not_found" }, { status: 404 });
  }

  logOAuthRequest({ path: wellKnownPath, status: 200 });
  return Response.json(protectedResourceMetadata(), { headers: METADATA_HEADERS });
}
