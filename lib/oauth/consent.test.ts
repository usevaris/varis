import { beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({
  owner: { id: "var_ownr_00000000000001", name: "World Bank" } as
    | { id: string; name: string }
    | null,
  agent: null as { daily_credit_limit: number | null; per_call_credit_limit: number | null } | null,
  rpcs: [] as { name: string; args: Record<string, unknown> }[],
}));

vi.mock("@/lib/supabase/admin", () => {
  // Every select chain ends in maybeSingle; members and agents differ only in
  // what they return.
  const chain = (table: string) => {
    const self = {
      select: () => self,
      eq: () => self,
      is: () => self,
      order: () => self,
      limit: () => self,
      maybeSingle: async () => ({
        data: table === "members" ? (fake.owner ? { owner: fake.owner } : null) : fake.agent,
        error: null,
      }),
    };
    return self;
  };
  return {
    adminClient: () => ({
      from: chain,
      rpc: (name: string, args: Record<string, unknown>) => {
        fake.rpcs.push({ name, args });
        return {
          single: async () => ({
            data: { code: "var_oac_" + "c".repeat(40), agent_id: "a", grant_id: "g" },
            error: null,
          }),
        };
      },
    }),
  };
});

import {
  approveAgentConsent,
  creditsToLimitInput,
  denyAgentConsent,
  loadAgentConsent,
  parseLimitDollars,
} from "./consent";
import { signOAuthRequest } from "./request";
import { OAUTH_ISSUER } from "@/lib/constants";

const USER = "11111111-1111-1111-1111-111111111111";
const REQUEST = {
  clientId: "https://claude.ai/oauth/claude-code-client-metadata",
  clientName: "Claude Code",
  redirectUri: "http://localhost:51234/callback",
  codeChallenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
  resource: "https://api.usevaris.com/v1/mcp",
  state: "st-1",
  loopbackOnly: true,
};

beforeEach(() => {
  process.env.OAUTH_REQUEST_SECRET = "test-oauth-secret";
  fake.owner = { id: "var_ownr_00000000000001", name: "World Bank" };
  fake.agent = null;
  fake.rpcs = [];
});

describe("limits in dollars", () => {
  it.each([
    ["", null],
    ["  ", null],
    ["5", 50_000],
    ["0.25", 2_500],
    ["$1,000", 10_000_000],
  ])("reads %j as %j credits", (input, credits) => {
    expect(parseLimitDollars(input)).toBe(credits);
  });

  it.each(["0", "-1", "abc", "0.001", "999999999"])("rejects %j", (input) => {
    expect(parseLimitDollars(input)).toBeUndefined();
  });

  it("prefills stored limits as dollars, rounding sub-cent limits down", () => {
    expect(creditsToLimitInput(null)).toBe("");
    expect(creditsToLimitInput(50_000)).toBe("5.00");
    expect(creditsToLimitInput(2_050)).toBe("0.20");
  });
});

describe("loadAgentConsent", () => {
  it("shows the hosts, the owner, and no prefill on a first connection", async () => {
    const consent = await loadAgentConsent(signOAuthRequest(REQUEST), USER);
    expect(consent).toMatchObject({
      state: "ready",
      clientHost: "claude.ai",
      redirectHost: "localhost:51234",
      owner: { name: "World Bank" },
      existing: null,
    });
  });

  it("prefills the agent's limits on a reconnect", async () => {
    fake.agent = { daily_credit_limit: 50_000, per_call_credit_limit: null };
    const consent = await loadAgentConsent(signOAuthRequest(REQUEST), USER);
    expect(consent).toMatchObject({ existing: { daily: "5.00", perCall: "" } });
  });

  it("refuses a tampered or expired request", async () => {
    expect(await loadAgentConsent("bad.token", USER)).toEqual({ state: "invalid" });
    const old = signOAuthRequest(REQUEST, new Date(Date.now() - 11 * 60_000));
    expect(await loadAgentConsent(old, USER)).toEqual({ state: "expired" });
  });
});

describe("approveAgentConsent", () => {
  it("records the grant for the session's user and returns to the client with code, state, and iss", async () => {
    const result = await approveAgentConsent(signOAuthRequest(REQUEST), USER, {
      daily: "5",
      perCall: "",
    });

    expect(fake.rpcs).toEqual([{
      name: "approve_oauth_grant",
      args: {
        arg_user_id: USER,
        arg_owner_id: "var_ownr_00000000000001",
        arg_client_id: REQUEST.clientId,
        arg_client_name: "Claude Code",
        arg_redirect_uri: REQUEST.redirectUri,
        arg_code_challenge: REQUEST.codeChallenge,
        arg_resource: REQUEST.resource,
        arg_daily_credit_limit: 50_000,
        arg_per_call_credit_limit: null,
      },
    }]);
    expect(result.ok).toBe(true);
    const to = new URL((result as { redirectTo: string }).redirectTo);
    expect(`${to.origin}${to.pathname}`).toBe(REQUEST.redirectUri);
    expect(to.searchParams.get("code")).toBe("var_oac_" + "c".repeat(40));
    expect(to.searchParams.get("state")).toBe("st-1");
    expect(to.searchParams.get("iss")).toBe(OAUTH_ISSUER);
  });

  it("rejects a limit that isn't dollars, without recording anything", async () => {
    const result = await approveAgentConsent(signOAuthRequest(REQUEST), USER, {
      daily: "lots",
      perCall: "",
    });
    expect(result.ok).toBe(false);
    expect(fake.rpcs).toEqual([]);
  });

  it("rejects a tampered request, without recording anything", async () => {
    const result = await approveAgentConsent("bad.token", USER, { daily: "", perCall: "" });
    expect(result.ok).toBe(false);
    expect(fake.rpcs).toEqual([]);
  });
});

describe("denyAgentConsent", () => {
  it("returns to the client with access_denied, state, and iss", () => {
    const result = denyAgentConsent(signOAuthRequest(REQUEST));
    const to = new URL((result as { redirectTo: string }).redirectTo);
    expect(to.searchParams.get("error")).toBe("access_denied");
    expect(to.searchParams.get("state")).toBe("st-1");
    expect(to.searchParams.get("iss")).toBe(OAUTH_ISSUER);
    expect(to.searchParams.has("code")).toBe(false);
  });
});
