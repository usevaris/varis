import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  linkedUserId: "u-ada" as string | null,
  connectError: null as { code: string } | null,
  calls: [] as { name: string; args: Record<string, unknown> }[],
}));

vi.mock("@/lib/supabase/admin", () => ({
  adminClient: () => ({
    rpc: async (name: string, args: Record<string, unknown>) => {
      db.calls.push({ name, args });
      if (name === "user_id_for_github_account") return { data: db.linkedUserId, error: null };
      if (name === "connect_github_installation") {
        return db.connectError
          ? { data: null, error: db.connectError }
          : { data: "connected", error: null };
      }
      throw new Error(`unexpected rpc ${name}`);
    },
  }),
}));

import { NextRequest, NextResponse } from "next/server";
import {
  CONNECT_STATE_TTL_SECONDS,
  connectGithubInstallation,
  DEFAULT_GITHUB_RETURN_PATH,
  GITHUB_RETURN_COOKIE,
  githubAuthorizeUrl,
  githubConnectHref,
  githubReturnPath,
  readConnectState,
  rememberGithubReturnPath,
  returnFromGithub,
  signConnectState,
} from "./connect";

const ACTOR = { userId: "u-ada", ownerId: "var_ownr_AAAAAAAAAAAAAA" };

/** GitHub: the code exchange, /user, and /user/installations. */
let installations: { id: number; account: Record<string, unknown> }[];
let exchange: Record<string, unknown>;

beforeEach(() => {
  process.env.GITHUB_APP_CLIENT_ID = "Iv1.test";
  process.env.GITHUB_APP_CLIENT_SECRET = "client-secret";
  db.linkedUserId = "u-ada";
  db.connectError = null;
  db.calls = [];
  installations = [{ id: 5001, account: { id: 9001, login: "ada", type: "User" } }];
  exchange = { access_token: "ghu_user" };
  vi.spyOn(console, "error").mockImplementation(() => {});

  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url === "https://github.com/login/oauth/access_token") return Response.json(exchange);
      if (url === "https://api.github.com/user") return Response.json({ id: 1001 });
      if (url.startsWith("https://api.github.com/user/installations")) {
        return Response.json({ installations });
      }
      throw new Error(`unexpected fetch ${url}`);
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function connect(state = signConnectState({ ...ACTOR, installationId: 5001 })) {
  return connectGithubInstallation({ actor: ACTOR, code: "code-1", state });
}

describe("githubAuthorizeUrl", () => {
  it("sends the user to GitHub's OAuth page with the state and the callback", () => {
    const url = new URL(githubAuthorizeUrl("s.t"));
    expect(url.origin + url.pathname).toBe("https://github.com/login/oauth/authorize");
    expect(url.searchParams.get("client_id")).toBe("Iv1.test");
    expect(url.searchParams.get("state")).toBe("s.t");
    expect(url.searchParams.get("redirect_uri")).toMatch(/\/a\/github\/callback$/);
  });
});

describe("connectGithubInstallation", () => {
  it("connects an installation the linked GitHub account can reach", async () => {
    expect(await connect()).toBe("connected");
    expect(db.calls.at(-1)).toEqual({
      name: "connect_github_installation",
      args: {
        arg_installation_id: 5001,
        arg_owner_id: ACTOR.ownerId,
        arg_user_id: ACTOR.userId,
        arg_account_id: 9001,
        arg_account_login: "ada",
        arg_account_type: "User",
      },
    });
  });

  it("refuses a state another user started", async () => {
    const state = signConnectState({ ...ACTOR, userId: "u-mallory", installationId: 5001 });
    expect(await connect(state)).toBe("invalid");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("refuses a forged state", async () => {
    expect(await connect("forged.state")).toBe("invalid");
  });

  it("refuses a spent or bad code", async () => {
    exchange = { error: "bad_verification_code" };
    expect(await connect()).toBe("invalid");
  });

  it("refuses a GitHub account that isn't the one linked to the user", async () => {
    db.linkedUserId = "u-someone-else";
    expect(await connect()).toBe("not_linked");
    expect(db.calls.some((c) => c.name === "connect_github_installation")).toBe(false);
  });

  it("refuses an installation the user's GitHub account can't reach", async () => {
    installations = [{ id: 7777, account: { id: 9, login: "x", type: "User" } }];
    expect(await connect()).toBe("not_found");
    expect(db.calls.some((c) => c.name === "connect_github_installation")).toBe(false);
  });

  it("reports an installation another workspace connected first", async () => {
    db.connectError = { code: "23505" };
    expect(await connect()).toBe("taken");
  });

  it("reports any other database failure as failed", async () => {
    db.connectError = { code: "XX000" };
    expect(await connect()).toBe("failed");
  });
});

const STATE = { userId: "u-1", ownerId: "var_ownr_AAAAAAAAAAAAAA", installationId: 5001 };
const NOW = new Date("2026-12-01T12:00:00Z");

describe("connect state", () => {
  it("round-trips while fresh", () => {
    const token = signConnectState(STATE, NOW);
    expect(readConnectState(token, NOW)).toEqual({ status: "valid", state: STATE });
  });

  it("expires after its lifetime", () => {
    const token = signConnectState(STATE, NOW);
    const later = new Date(NOW.getTime() + CONNECT_STATE_TTL_SECONDS * 1000);
    expect(readConnectState(token, later)).toEqual({ status: "expired" });
  });

  it("rejects a swapped installation", () => {
    const token = signConnectState(STATE, NOW);
    const [body, signature] = token.split(".");
    const payload = JSON.parse(Buffer.from(body, "base64url").toString());
    payload.i = 6002;
    const forged = `${Buffer.from(JSON.stringify(payload)).toString("base64url")}.${signature}`;
    expect(readConnectState(forged, NOW)).toEqual({ status: "invalid" });
  });

  it("rejects a state signed under another client secret", () => {
    const token = signConnectState(STATE, NOW);
    process.env.GITHUB_APP_CLIENT_SECRET = "rotated-secret";
    expect(readConnectState(token, NOW)).toEqual({ status: "invalid" });
  });

  it("signs with a key derived from the client secret, never the secret itself", () => {
    const token = signConnectState(STATE, NOW);
    const [body, signature] = token.split(".");
    const direct = createHmac("sha256", "client-secret").update(body).digest("base64url");
    expect(signature).not.toBe(direct);
  });

  it("rejects garbage without throwing", () => {
    expect(readConnectState("", NOW)).toEqual({ status: "invalid" });
    expect(readConnectState("a.b.c", NOW)).toEqual({ status: "invalid" });
    expect(readConnectState("not-a-token", NOW)).toEqual({ status: "invalid" });
  });
});

describe("githubReturnPath", () => {
  it("keeps a dashboard page, query included", () => {
    expect(githubReturnPath("/a/services")).toBe("/a/services");
    expect(githubReturnPath("/a/settings?tab=github")).toBe("/a/settings?tab=github");
  });

  it("falls back for anything outside the dashboard or off the site", () => {
    for (const value of [null, "", "/sign-in", "https://evil.example/a/x", "//evil.example", "/\\evil"]) {
      expect(githubReturnPath(value)).toBe(DEFAULT_GITHUB_RETURN_PATH);
    }
  });
});

describe("githubConnectHref", () => {
  it("links to the connect route with the page to return to", () => {
    expect(githubConnectHref("/a/services")).toBe("/a/github/connect?next=%2Fa%2Fservices");
  });
});

describe("the trip through GitHub", () => {
  it("returns to the remembered page with the outcome, and clears the cookie", () => {
    const start = NextResponse.redirect("https://github.com/apps/varis/installations/new");
    rememberGithubReturnPath(start, "/a/services");
    const cookie = start.cookies.get(GITHUB_RETURN_COOKIE);
    expect(cookie?.value).toBe("/a/services");
    expect(cookie?.httpOnly).toBe(true);

    const back = new NextRequest("https://usevaris.com/a/github/callback?code=c", {
      headers: { cookie: `${GITHUB_RETURN_COOKIE}=${encodeURIComponent("/a/services")}` },
    });
    const response = returnFromGithub(back, "connected");

    expect(response.headers.get("location")).toBe("https://usevaris.com/a/services?github=connected");
    expect(response.cookies.get(GITHUB_RETURN_COOKIE)?.value).toBe("");
  });

  it("returns to the default page when the cookie is missing", () => {
    const request = new NextRequest("https://usevaris.com/a/github/setup?setup_action=request");
    expect(returnFromGithub(request, "requested").headers.get("location")).toBe(
      "https://usevaris.com/a/skills?github=requested",
    );
  });
});
