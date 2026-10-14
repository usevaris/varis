import { describe, expect, it, vi } from "vitest";
import {
  fetchClientMetadata,
  isLoopbackOnly,
  matchRedirectUri,
} from "./client";

const CLAUDE_CODE_ID = "https://claude.ai/oauth/claude-code-client-metadata";

// Claude Code's real document, fetched 2026-10-13.
const CLAUDE_CODE_DOCUMENT = {
  client_id: CLAUDE_CODE_ID,
  client_name: "Claude Code",
  client_uri: "https://claude.ai",
  redirect_uris: ["http://localhost/callback", "http://127.0.0.1/callback"],
  grant_types: ["authorization_code", "refresh_token"],
  response_types: ["code"],
  token_endpoint_auth_method: "none",
};

const publicLookup = async () => [{ address: "160.79.104.10", family: 4 }];

function serving(body: unknown, init: ResponseInit = {}) {
  return vi.fn<typeof fetch>(async () =>
    new Response(typeof body === "string" ? body : JSON.stringify(body), init)
  );
}

describe("fetchClientMetadata", () => {
  it("reads Claude Code's real document", async () => {
    const fetchMock = serving(CLAUDE_CODE_DOCUMENT);
    const result = await fetchClientMetadata(CLAUDE_CODE_ID, {
      fetch: fetchMock,
      lookup: publicLookup,
    });

    expect(result).toEqual({
      ok: true,
      metadata: {
        clientId: CLAUDE_CODE_ID,
        clientName: "Claude Code",
        redirectUris: ["http://localhost/callback", "http://127.0.0.1/callback"],
      },
    });
    expect(fetchMock.mock.calls[0]![1]).toMatchObject({ redirect: "manual" });
  });

  it("rejects a document whose client_id is not its URL", async () => {
    const result = await fetchClientMetadata(CLAUDE_CODE_ID, {
      fetch: serving({ ...CLAUDE_CODE_DOCUMENT, client_id: "https://evil.example/c" }),
      lookup: publicLookup,
    });
    expect(result).toMatchObject({ ok: false, error: expect.stringMatching(/does not match/) });
  });

  it("rejects a client_id with a private IP, without fetching", async () => {
    const fetchMock = serving(CLAUDE_CODE_DOCUMENT);
    const result = await fetchClientMetadata("https://169.254.169.254/meta", {
      fetch: fetchMock,
      lookup: publicLookup,
    });
    expect(result.ok).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects a hostname that resolves to a private address, without fetching", async () => {
    const fetchMock = serving(CLAUDE_CODE_DOCUMENT);
    const result = await fetchClientMetadata("https://internal.example/client", {
      fetch: fetchMock,
      lookup: async () => [{ address: "10.0.0.5", family: 4 }],
    });
    expect(result).toMatchObject({ ok: false, error: expect.stringMatching(/public address/) });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not follow a redirect", async () => {
    const result = await fetchClientMetadata(CLAUDE_CODE_ID, {
      fetch: serving("", { status: 302, headers: { Location: "http://10.0.0.5/" } }),
      lookup: publicLookup,
    });
    expect(result).toMatchObject({ ok: false, error: expect.stringMatching(/redirects/) });
  });

  it("rejects a body over 10 KB, declared or not", async () => {
    const big = JSON.stringify({ ...CLAUDE_CODE_DOCUMENT, pad: "x".repeat(11_000) });

    const declared = await fetchClientMetadata(CLAUDE_CODE_ID, {
      fetch: serving(big, { headers: { "Content-Length": String(big.length) } }),
      lookup: publicLookup,
    });
    expect(declared).toMatchObject({ ok: false, error: expect.stringMatching(/10 KB/) });

    const streamed = await fetchClientMetadata(CLAUDE_CODE_ID, {
      fetch: vi.fn(async () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(new TextEncoder().encode(big));
              controller.close();
            },
          }),
        )
      ),
      lookup: publicLookup,
    });
    expect(streamed).toMatchObject({ ok: false, error: expect.stringMatching(/10 KB/) });
  });

  it.each([
    ["http", "http://claude.ai/oauth/client"],
    ["no path", "https://claude.ai/"],
    ["a fragment", "https://claude.ai/client#x"],
    ["not a URL", "claude-code"],
  ])("rejects a client_id with %s", async (_label, clientId) => {
    const fetchMock = serving(CLAUDE_CODE_DOCUMENT);
    const result = await fetchClientMetadata(clientId, { fetch: fetchMock, lookup: publicLookup });
    expect(result.ok).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ["no client_name", { client_name: undefined }],
    ["no redirect_uris", { redirect_uris: [] }],
    ["a client secret method", { token_endpoint_auth_method: "client_secret_basic" }],
  ])("rejects a document with %s", async (_label, patch) => {
    const result = await fetchClientMetadata(CLAUDE_CODE_ID, {
      fetch: serving({ ...CLAUDE_CODE_DOCUMENT, ...patch }),
      lookup: publicLookup,
    });
    expect(result.ok).toBe(false);
  });

  it("rejects a non-2xx and a fetch that throws", async () => {
    expect(
      (await fetchClientMetadata(CLAUDE_CODE_ID, {
        fetch: serving("nope", { status: 404 }),
        lookup: publicLookup,
      })).ok,
    ).toBe(false);
    expect(
      (await fetchClientMetadata(CLAUDE_CODE_ID, {
        fetch: vi.fn(async () => {
          throw new DOMException("timed out", "TimeoutError");
        }),
        lookup: publicLookup,
      })).ok,
    ).toBe(false);
  });
});

describe("matchRedirectUri", () => {
  const claudeCode = CLAUDE_CODE_DOCUMENT.redirect_uris;

  it("matches loopback on any port", () => {
    expect(matchRedirectUri("http://localhost:51234/callback", claudeCode)).toBe(true);
    expect(matchRedirectUri("http://127.0.0.1:8080/callback", claudeCode)).toBe(true);
    expect(matchRedirectUri("http://localhost/callback", claudeCode)).toBe(true);
    expect(matchRedirectUri("http://[::1]:9000/cb", ["http://[::1]/cb"])).toBe(true);
  });

  it("still matches loopback on host and path", () => {
    expect(matchRedirectUri("http://localhost:51234/other", claudeCode)).toBe(false);
    expect(matchRedirectUri("http://[::1]:51234/callback", claudeCode)).toBe(false);
    expect(matchRedirectUri("http://localhost:1/callback?x=1", claudeCode)).toBe(false);
  });

  it("matches anything else exactly", () => {
    const hosted = ["https://claude.ai/api/mcp/auth_callback"];
    expect(matchRedirectUri("https://claude.ai/api/mcp/auth_callback", hosted)).toBe(true);
    expect(matchRedirectUri("https://claude.ai:443/api/mcp/auth_callback/", hosted)).toBe(false);
    expect(matchRedirectUri("https://claude.ai:8443/api/mcp/auth_callback", hosted)).toBe(false);
  });

  it("refuses non-loopback http, fragments, and other schemes even when registered", () => {
    expect(matchRedirectUri("http://example.com/cb", ["http://example.com/cb"])).toBe(false);
    expect(matchRedirectUri("https://a.example/cb#x", ["https://a.example/cb#x"])).toBe(false);
    expect(matchRedirectUri("javascript:alert(1)", ["javascript:alert(1)"])).toBe(false);
  });
});

describe("isLoopbackOnly", () => {
  it("is true for Claude Code and false for a hosted client", () => {
    expect(isLoopbackOnly(CLAUDE_CODE_DOCUMENT.redirect_uris)).toBe(true);
    expect(
      isLoopbackOnly(["https://claude.ai/api/mcp/auth_callback", "http://localhost/cb"]),
    ).toBe(false);
  });
});
