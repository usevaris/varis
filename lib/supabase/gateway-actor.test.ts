import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Device token resolution for the developer path. Tables are faked per name;
// each query records its filters so the tests can check what was asked.
type Row = Record<string, unknown>;

const db = vi.hoisted(() => ({
  deviceTokens: [] as Row[],
  members: [] as Row[],
  credentials: [] as Row[],
  lookups: [] as string[],
  updates: [] as { table: string; values: Row; filters: [string, unknown][] }[],
  afterCallbacks: [] as (() => unknown)[],
}));

function table(name: string) {
  const filters: [string, unknown][] = [];
  let pendingUpdate: Row | null = null;

  const source = name === "device_tokens"
    ? db.deviceTokens
    : name === "agent_credentials"
    ? db.credentials
    : db.members;
  const rows = () =>
    source.filter((row) => filters.every(([col, val]) => row[col] === val));

  const chain: Record<string, unknown> = {
    select: () => chain,
    eq: (col: string, val: unknown) => {
      filters.push([col, val]);
      return chain;
    },
    is: (col: string, val: unknown) => {
      filters.push([col, val]);
      return chain;
    },
    update: (values: Row) => {
      pendingUpdate = values;
      return chain;
    },
    maybeSingle: async () => {
      db.lookups.push(name);
      return { data: rows()[0] ?? null, error: null };
    },
    then: (resolve: (v: unknown) => unknown) => {
      if (pendingUpdate) {
        db.updates.push({ table: name, values: pendingUpdate, filters });
      }
      return resolve({ data: null, error: null });
    },
  };
  return chain;
}

vi.mock("@/lib/supabase/admin", () => ({
  adminClient: () => ({ from: (name: string) => table(name) }),
}));

vi.mock("next/server", () => ({
  after: (cb: () => unknown) => db.afterCallbacks.push(cb),
}));

import {
  PERMISSIONS,
  requireAgent,
  resolveAgentOrDeveloper,
  requireDeveloperWithMembership,
  requireStandaloneDeveloper,
} from "@/lib/supabase/gateway-actor";

const TOKEN = "var_dt_" + "a".repeat(40);
const USER_ID = "11111111-1111-1111-1111-111111111111";
const OWNER_ID = "var_ownr_aaaaaaaaaaaaaa";
const DAY = 24 * 60 * 60 * 1000;

const hash = (s: string) => createHash("sha256").update(s).digest("hex");

function headers(
  { token = TOKEN, owner = OWNER_ID }: { token?: string | null; owner?: string | null } = {},
) {
  const h = new Headers();
  if (token) h.set("Authorization", `Bearer ${token}`);
  if (owner) h.set("X-Varis-Owner-Identifier", owner);
  return h;
}

function deviceToken(overrides: Row = {}) {
  return {
    id: "var_dvtk_aaaaaaaaaaaaaa",
    user_id: USER_ID,
    token_hash: hash(TOKEN),
    revoked_at: null,
    expires_at: new Date(Date.now() + 100 * DAY).toISOString(),
    last_used_at: new Date(Date.now() - 2 * DAY).toISOString(),
    ...overrides,
  };
}

const develop = (h = headers()) =>
  requireDeveloperWithMembership(h, [PERMISSIONS.servicesWrite]);

async function runAfter() {
  for (const cb of db.afterCallbacks) await cb();
}

beforeEach(() => {
  db.deviceTokens = [deviceToken()];
  db.members = [{ user_id: USER_ID, owner_id: OWNER_ID, role: "admin" }];
  db.updates = [];
  db.afterCallbacks = [];
  db.credentials = [oauthCredential()];
  db.lookups = [];
});

const OAUTH_TOKEN = "var_oat_" + "o".repeat(40);
const AGENT = { id: "var_agnt_aaaaaaaaaaaaaa", owner_id: OWNER_ID, revoked_at: null };

function oauthCredential(overrides: Row = {}) {
  return {
    id: "var_cred_aaaaaaaaaaaaaa",
    credential_type: "oauth",
    secret_hash: hash(OAUTH_TOKEN),
    revoked_at: null,
    expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    agents: AGENT,
    ...overrides,
  };
}

describe("requireDeveloperWithMembership with a device token", () => {
  it("resolves a valid token to the user and owner", async () => {
    const result = await develop();
    expect(result).toEqual({
      ok: true,
      actor: { kind: "developer", userId: USER_ID, ownerId: OWNER_ID, role: "admin" },
    });
  });

  it("rejects an expired token", async () => {
    db.deviceTokens = [
      deviceToken({ expires_at: new Date(Date.now() - 1000).toISOString() }),
    ];
    expect(await develop()).toMatchObject({
      ok: false,
      status: 401,
      code: "credential_expired",
    });
  });

  it("rejects a revoked token", async () => {
    db.deviceTokens = [deviceToken({ revoked_at: new Date().toISOString() })];
    expect(await develop()).toMatchObject({
      ok: false,
      status: 401,
      code: "credential_revoked",
    });
  });

  it("rejects a valid token for an owner the user is not a member of, with 403", async () => {
    const result = await develop(headers({ owner: "var_ownr_bbbbbbbbbbbbbb" }));
    expect(result).toMatchObject({ ok: false, status: 403, code: "not_a_member" });
  });

  it("rejects an unknown token", async () => {
    const result = await develop(headers({ token: "var_dt_" + "z".repeat(40) }));
    expect(result).toMatchObject({
      ok: false,
      status: 401,
      code: "invalid_credential",
    });
  });

  it("requires the owner header", async () => {
    expect(await develop(headers({ owner: null }))).toMatchObject({
      ok: false,
      status: 401,
      code: "missing_owner",
    });
  });

  it("no longer accepts a Supabase access token", async () => {
    const result = await develop(
      headers({ token: "eyJhbGci.eyJzdWIi.c2lnbmF0dXJl" }),
    );
    expect(result).toMatchObject({
      ok: false,
      status: 401,
      code: "invalid_credential",
    });
  });

  it("refuses an agent key on a developer route", async () => {
    db.deviceTokens = [];
    const result = await develop(headers({ token: "var_ak_" + "a".repeat(40) }));
    // The agent key is unknown here too, so it fails before the type check;
    // either way it never resolves to a developer.
    expect(result.ok).toBe(false);
  });
});

describe("sliding expiry", () => {
  it("pushes the expiry to 180 days out when last used over a day ago", async () => {
    await develop();
    await runAfter();

    expect(db.updates).toHaveLength(1);
    const { table, values, filters } = db.updates[0];
    expect(table).toBe("device_tokens");
    expect(filters).toContainEqual(["id", "var_dvtk_aaaaaaaaaaaaaa"]);
    expect(filters).toContainEqual(["revoked_at", null]);

    const expiresIn = Date.parse(values.expires_at as string) - Date.now();
    expect(expiresIn).toBeGreaterThan(179 * DAY);
    expect(expiresIn).toBeLessThanOrEqual(180 * DAY);
  });

  it("writes nothing when last used under a day ago", async () => {
    db.deviceTokens = [
      deviceToken({ last_used_at: new Date(Date.now() - 60_000).toISOString() }),
    ];
    await develop();
    await runAfter();
    expect(db.afterCallbacks).toHaveLength(0);
    expect(db.updates).toHaveLength(0);
  });

  it("writes on first use", async () => {
    db.deviceTokens = [deviceToken({ last_used_at: null })];
    await develop();
    await runAfter();
    expect(db.updates).toHaveLength(1);
  });

  it("writes nothing for a rejected token", async () => {
    db.deviceTokens = [deviceToken({ revoked_at: new Date().toISOString() })];
    await develop();
    expect(db.afterCallbacks).toHaveLength(0);
  });
});

describe("requireAgent", () => {
  it("refuses a device token with 403 before any lookup", async () => {
    const result = await requireAgent(headers());
    expect(result).toMatchObject({
      ok: false,
      status: 403,
      code: "wrong_credential_type",
    });
    expect(db.afterCallbacks).toHaveLength(0);
  });
});

describe("requireStandaloneDeveloper", () => {
  it("resolves a device token with no owner header", async () => {
    const result = await requireStandaloneDeveloper(headers({ owner: null }));
    expect(result).toEqual({
      ok: true,
      developer: { userId: USER_ID, deviceTokenId: "var_dvtk_aaaaaaaaaaaaaa" },
    });
  });

  it("slides the expiry like any other use", async () => {
    await requireStandaloneDeveloper(headers({ owner: null }));
    await runAfter();
    expect(db.updates).toHaveLength(1);
  });

  it("rejects a revoked token", async () => {
    db.deviceTokens = [deviceToken({ revoked_at: new Date().toISOString() })];
    expect(await requireStandaloneDeveloper(headers())).toMatchObject({
      ok: false,
      status: 401,
      code: "credential_revoked",
    });
  });

  it("refuses an agent key with 403 before any lookup", async () => {
    const result = await requireStandaloneDeveloper(
      headers({ token: "var_ak_" + "a".repeat(40) }),
    );
    expect(result).toMatchObject({
      ok: false,
      status: 403,
      code: "wrong_credential_type",
    });
  });

  it("rejects a missing or unrecognised token", async () => {
    expect(await requireStandaloneDeveloper(headers({ token: null })))
      .toMatchObject({ ok: false, status: 401, code: "missing_credential" });
    expect(
      await requireStandaloneDeveloper(
        headers({ token: "eyJhbGci.eyJzdWIi.c2lnbmF0dXJl" }),
      ),
    ).toMatchObject({ ok: false, status: 401, code: "invalid_credential" });
  });
});

describe("OAuth access tokens", () => {
  const bearer = (token: string) => headers({ token, owner: null });

  it("work on the MCP server, which passes allowOAuth", async () => {
    expect(await requireAgent(bearer(OAUTH_TOKEN), { allowOAuth: true })).toEqual({
      ok: true,
      actor: {
        kind: "agent",
        agentId: AGENT.id,
        ownerId: OWNER_ID,
        credentialId: "var_cred_aaaaaaaaaaaaaa",
      },
    });
  });

  it("are refused on the REST gateway with 403, before any lookup", async () => {
    expect(await requireAgent(bearer(OAUTH_TOKEN))).toMatchObject({
      ok: false,
      status: 403,
      code: "wrong_credential_type",
    });
    expect(db.lookups).toEqual([]);
  });

  it("are refused on discovery", async () => {
    expect(await resolveAgentOrDeveloper(bearer(OAUTH_TOKEN))).toMatchObject({
      ok: false,
      status: 403,
    });
  });

  it("answer 401 once expired", async () => {
    db.credentials = [oauthCredential({ expires_at: new Date(Date.now() - 1000).toISOString() })];
    expect(await requireAgent(bearer(OAUTH_TOKEN), { allowOAuth: true })).toMatchObject({
      ok: false,
      status: 401,
      code: "credential_expired",
    });
  });

  it("answer 401 once their agent is revoked", async () => {
    db.credentials = [oauthCredential({ agents: { ...AGENT, revoked_at: new Date().toISOString() } })];
    expect(await requireAgent(bearer(OAUTH_TOKEN), { allowOAuth: true })).toMatchObject({
      ok: false,
      status: 401,
      code: "agent_revoked",
    });
  });

  it("must resolve to an oauth row, not a key", async () => {
    db.credentials = [oauthCredential({ credential_type: "key" })];
    expect(await requireAgent(bearer(OAUTH_TOKEN), { allowOAuth: true })).toMatchObject({
      ok: false,
      status: 401,
      code: "invalid_credential",
    });
  });
});
