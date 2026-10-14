import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The SQL is covered by supabase/tests/oauth_grant_test.sql. This fake keeps
// just enough of its rules (single-use codes, rotation, reuse revoking the
// grant, resource matching) to prove the route passes the right arguments
// and turns each outcome into the OAuth response a client expects.

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

type Grant = {
  codeHash: string;
  codeUsed: boolean;
  revoked: boolean;
  clientId: string;
  redirectUri: string;
  challenge: string;
  resource: string;
  refreshHash: string | null;
  previousRefreshHash: string | null;
};

const fake = vi.hoisted(() => ({
  grants: [] as Grant[],
  calls: [] as { name: string; args: Record<string, unknown> }[],
  seq: 0,
  fail: false,
}));

vi.mock("@/lib/supabase/admin", () => {
  const sha = (s: string) =>
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require("node:crypto").createHash("sha256").update(s).digest("hex");

  const result = (outcome: string, grant?: Grant) => {
    if (outcome !== "issued" || !grant) {
      return { outcome, access_token: null, refresh_token: null, access_expires_at: null };
    }
    const n = ++fake.seq;
    const refresh = `var_ort_${String(n).padStart(40, "r")}`;
    grant.previousRefreshHash = grant.refreshHash;
    grant.refreshHash = sha(refresh);
    return {
      outcome,
      access_token: `var_oat_${String(n).padStart(40, "a")}`,
      refresh_token: refresh,
      access_expires_at: new Date(Date.now() + 3_600_000).toISOString(),
    };
  };

  const rpcs: Record<string, (a: Record<string, string | null>) => unknown> = {
    exchange_oauth_code(a) {
      const g = fake.grants.find((x) => x.codeHash === a.arg_code_hash);
      if (!g) return result("invalid_grant");
      if (g.codeUsed) {
        g.revoked = true;
        return result("invalid_grant");
      }
      if (
        g.revoked || g.clientId !== a.arg_client_id ||
        g.redirectUri !== a.arg_redirect_uri || g.challenge !== a.arg_code_challenge
      ) return result("invalid_grant");
      if (a.arg_resource !== null && a.arg_resource !== g.resource) {
        return result("invalid_target");
      }
      g.codeUsed = true;
      return result("issued", g);
    },
    rotate_oauth_refresh_token(a) {
      const g = fake.grants.find((x) => x.refreshHash === a.arg_refresh_hash);
      if (!g) {
        const reused = fake.grants.find((x) => x.previousRefreshHash === a.arg_refresh_hash);
        if (reused) reused.revoked = true;
        return result("invalid_grant");
      }
      if (g.revoked || g.clientId !== a.arg_client_id) return result("invalid_grant");
      if (a.arg_resource !== null && a.arg_resource !== g.resource) {
        return result("invalid_target");
      }
      return result("issued", g);
    },
  };

  return {
    adminClient: () => ({
      rpc: (name: string, args: Record<string, string | null>) => {
        fake.calls.push({ name, args });
        return {
          single: async () =>
            fake.fail
              ? { data: null, error: { message: "boom" } }
              : { data: rpcs[name]!(args), error: null },
        };
      },
    }),
  };
});

import { POST } from "./route";

const CLIENT_ID = "https://claude.ai/oauth/claude-code-client-metadata";
const REDIRECT = "http://localhost:51234/callback";
const RESOURCE = "https://api.usevaris.com/v1/mcp";
const VERIFIER = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
const CHALLENGE = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
const CODE = "var_oac_" + "c".repeat(40);

function token(fields: Record<string, string | undefined>, contentType = "application/x-www-form-urlencoded") {
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(fields)) if (v !== undefined) body.set(k, v);
  return POST(
    new Request("http://localhost/api/v1/oauth/token", {
      method: "POST",
      headers: { "Content-Type": contentType },
      body: body.toString(),
    }),
  );
}

const EXCHANGE = {
  grant_type: "authorization_code",
  code: CODE,
  code_verifier: VERIFIER,
  client_id: CLIENT_ID,
  redirect_uri: REDIRECT,
  resource: RESOURCE,
};

const refresh = (refreshToken: string, extra: Record<string, string> = {}) =>
  token({ grant_type: "refresh_token", refresh_token: refreshToken, client_id: CLIENT_ID, ...extra });

beforeEach(() => {
  fake.grants = [{
    codeHash: sha256(CODE),
    codeUsed: false,
    revoked: false,
    clientId: CLIENT_ID,
    redirectUri: REDIRECT,
    challenge: CHALLENGE,
    resource: RESOURCE,
    refreshHash: null,
    previousRefreshHash: null,
  }];
  fake.calls = [];
  fake.seq = 0;
  fake.fail = false;
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("POST /v1/oauth/token", () => {
  describe("authorization_code", () => {
    it("exchanges a code for an uncached token pair, passing hashes and the S256 challenge", async () => {
      const res = await token(EXCHANGE);

      expect(res.status).toBe(200);
      expect(res.headers.get("Cache-Control")).toBe("no-store");
      const body = await res.json();
      expect(body).toEqual({
        access_token: expect.stringMatching(/^var_oat_/),
        token_type: "Bearer",
        expires_in: expect.any(Number),
        refresh_token: expect.stringMatching(/^var_ort_/),
      });
      expect(body.expires_in).toBeGreaterThan(3590);
      expect(fake.calls[0]).toEqual({
        name: "exchange_oauth_code",
        args: {
          arg_code_hash: sha256(CODE),
          arg_client_id: CLIENT_ID,
          arg_redirect_uri: REDIRECT,
          arg_code_challenge: CHALLENGE,
          arg_resource: RESOURCE,
        },
      });
    });

    it("passes a missing resource as null", async () => {
      await token({ ...EXCHANGE, resource: undefined });
      expect(fake.calls[0]!.args.arg_resource).toBeNull();
    });

    it("fails a reused code with invalid_grant", async () => {
      expect((await token(EXCHANGE)).status).toBe(200);
      const res = await token(EXCHANGE);
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe("invalid_grant");
      expect(fake.grants[0]!.revoked).toBe(true);
    });

    it("fails a wrong verifier with invalid_grant", async () => {
      const res = await token({ ...EXCHANGE, code_verifier: "x".repeat(43) });
      expect((await res.json()).error).toBe("invalid_grant");
    });

    it("answers a mismatched resource with invalid_target", async () => {
      const res = await token({ ...EXCHANGE, resource: "https://api.usevaris.com/v1/invoke" });
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe("invalid_target");
    });

    it.each(["code", "code_verifier", "client_id", "redirect_uri"])(
      "requires %s",
      async (field) => {
        const res = await token({ ...EXCHANGE, [field]: undefined });
        expect((await res.json()).error).toBe("invalid_request");
        expect(fake.calls).toEqual([]);
      },
    );
  });

  describe("refresh_token", () => {
    async function firstPair() {
      return (await token(EXCHANGE)).json();
    }

    it("rotates: a new pair, and the old refresh token no longer works", async () => {
      const first = await firstPair();
      const res = await refresh(first.refresh_token);

      expect(res.status).toBe(200);
      const second = await res.json();
      expect(second.refresh_token).not.toBe(first.refresh_token);
      expect(second.access_token).not.toBe(first.access_token);
    });

    it("fails a reused refresh token and kills the new one", async () => {
      const first = await firstPair();
      const second = await (await refresh(first.refresh_token)).json();

      const reused = await refresh(first.refresh_token);
      expect(reused.status).toBe(400);
      expect((await reused.json()).error).toBe("invalid_grant");

      const killed = await refresh(second.refresh_token);
      expect((await killed.json()).error).toBe("invalid_grant");
    });

    it("answers a mismatched resource with invalid_target", async () => {
      const first = await firstPair();
      const res = await refresh(first.refresh_token, { resource: "https://evil.example/mcp" });
      expect((await res.json()).error).toBe("invalid_target");
    });

    it("answers an unknown refresh token with invalid_grant", async () => {
      const res = await refresh("var_ort_" + "z".repeat(40));
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe("invalid_grant");
    });
  });

  describe("request shape", () => {
    it("takes form bodies only", async () => {
      const res = await POST(
        new Request("http://localhost/api/v1/oauth/token", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(EXCHANGE),
        }),
      );
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe("invalid_request");
      expect(fake.calls).toEqual([]);
    });

    it("rejects an unsupported grant type", async () => {
      const res = await token({ grant_type: "client_credentials", client_id: CLIENT_ID });
      expect((await res.json()).error).toBe("unsupported_grant_type");
    });

    it("rejects a repeated parameter", async () => {
      const res = await POST(
        new Request("http://localhost/api/v1/oauth/token", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: "grant_type=refresh_token&refresh_token=a&refresh_token=b&client_id=x",
        }),
      );
      expect((await res.json()).error).toBe("invalid_request");
    });

    it("answers 500 server_error when the database fails", async () => {
      fake.fail = true;
      const res = await token(EXCHANGE);
      expect(res.status).toBe(500);
      expect((await res.json()).error).toBe("server_error");
    });

    it("logs the grant type and status, never a secret", async () => {
      const info = vi.spyOn(console, "info").mockImplementation(() => {});
      const pair = await (await token(EXCHANGE)).json();
      const logged = JSON.stringify(info.mock.calls);
      expect(logged).toContain("authorization_code");
      expect(logged).not.toContain(CODE);
      expect(logged).not.toContain(VERIFIER);
      expect(logged).not.toContain(pair.access_token);
      expect(logged).not.toContain(pair.refresh_token);
    });
  });
});
