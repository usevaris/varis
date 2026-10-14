import { describe, expect, it } from "vitest";
import {
  authorisationServerMetadata,
  isProtectedResourceMetadataPath,
  protectedResourceMetadata,
} from "./metadata";
import { MCP_RESOURCE_URL, OAUTH_ISSUER } from "@/lib/constants";

describe("discovery documents", () => {
  it("names the MCP server as the resource and Varis as its authorisation server", () => {
    expect(protectedResourceMetadata()).toEqual({
      resource: MCP_RESOURCE_URL,
      authorization_servers: [OAUTH_ISSUER],
      bearer_methods_supported: ["header"],
    });
  });

  it("advertises what Claude needs to use CIMD", () => {
    const metadata = authorisationServerMetadata();
    expect(metadata.issuer).toBe(OAUTH_ISSUER);
    expect(metadata.client_id_metadata_document_supported).toBe(true);
    expect(metadata.token_endpoint_auth_methods_supported).toContain("none");
    expect(metadata.code_challenge_methods_supported).toEqual(["S256"]);
    expect(metadata.authorization_response_iss_parameter_supported).toBe(true);
  });

  it("answers at the resource's path and the bare well-known URL only", () => {
    const resourcePath = new URL(MCP_RESOURCE_URL).pathname.split("/").filter(Boolean);
    expect(isProtectedResourceMetadataPath([])).toBe(true);
    expect(isProtectedResourceMetadataPath(resourcePath)).toBe(true);
    expect(isProtectedResourceMetadataPath(["v1", "invoke"])).toBe(false);
  });
});
