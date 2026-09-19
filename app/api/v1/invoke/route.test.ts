import { createHash, createPublicKey, verify } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Env before any module under test reads it.
const { publicKeyPem } = vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { generateKeyPairSync } = require("node:crypto");
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  process.env.VARIS_SIGNING_PRIVATE_KEY = Buffer.from(
    privateKey.export({ type: "pkcs8", format: "pem" }),
  ).toString("base64");
  process.env.VARIS_SIGNING_KEY_ID = "test-key";
  return {
    publicKeyPem: publicKey.export({ type: "spki", format: "pem" }) as string,
  };
});

// --- In-memory database -----------------------------------------------------
//
// Mirrors the rules of begin_invocation and complete_invocation that the route
// depends on: idempotency on (agent_id, idempotency_key), replay returning the
// original row, and single terminal transition.

type Row = Record<string, unknown>;

const db = vi.hoisted(() => ({
  credentials: [] as Row[],
  agents: [] as Row[],
  services: [] as Row[],
  invocations: [] as Row[],
  rpcCalls: [] as { name: string; args: Row }[],
  fromCalls: [] as string[],
  failComplete: false,
  afterCallbacks: [] as (() => unknown)[],
  seq: 0,
}));

function rpcResult(data: unknown, error: { message: string } | null) {
  const result = { data, error };
  return {
    single: async () => result,
    then: (resolve: (v: typeof result) => unknown) => resolve(result),
  };
}

function beginInvocation(args: Row) {
  const agent = db.agents.find((a) => a.id === args.arg_agent_id);
  if (!agent) return rpcResult(null, { message: "agent_not_found" });
  if (agent.revoked_at) return rpcResult(null, { message: "agent_revoked" });
  const service = db.services.find((s) => s.id === args.arg_service_id);
  if (!service) return rpcResult(null, { message: "service_not_found" });
  if (service.status !== "published")
    return rpcResult(null, { message: "service_not_invocable" });

  const existing = db.invocations.find(
    (i) =>
      i.agent_id === args.arg_agent_id &&
      i.idempotency_key === args.arg_idempotency_key,
  );
  if (existing) {
    if (existing.service_id !== args.arg_service_id)
      return rpcResult(null, { message: "idempotency_key_reuse" });
    return rpcResult({ ...existing }, null);
  }

  const row: Row = {
    id: `var_invk_${String(++db.seq).padStart(14, "0")}`,
    agent_owner_id: agent.owner_id,
    agent_id: agent.id,
    service_id: service.id,
    provider_owner_id: service.owner_id,
    request_id: args.arg_request_id,
    idempotency_key: args.arg_idempotency_key,
    price_credits: service.price_credits,
    status: "processing",
    failure_reason: null,
    provider_status_code: null,
    provider_started_at: null,
    provider_completed_at: null,
    completed_at: null,
  };
  db.invocations.push(row);
  return rpcResult({ ...row }, null);
}

function completeInvocation(args: Row) {
  if (db.failComplete) throw new Error("connection reset");
  const row = db.invocations.find((i) => i.id === args.arg_invocation_id);
  if (!row) return rpcResult(null, { message: "invocation_not_found" });
  if (row.status !== "processing")
    return rpcResult(null, { message: "invocation_already_completed" });
  Object.assign(row, {
    status: args.arg_status,
    failure_reason: args.arg_failure_reason ?? null,
    provider_status_code: args.arg_provider_status_code ?? null,
    provider_started_at: args.arg_provider_started_at ?? null,
    provider_completed_at: args.arg_provider_completed_at ?? null,
    completed_at: new Date().toISOString(),
  });
  return rpcResult({ ...row }, null);
}

function fakeAdmin() {
  return {
    from(table: string) {
      db.fromCalls.push(table);
      return {
        select() {
          return {
            eq(column: string, value: unknown) {
              return {
                async maybeSingle() {
                  if (table === "agent_credentials") {
                    const cred = db.credentials.find(
                      (c) => c[column] === value,
                    );
                    if (!cred) return { data: null, error: null };
                    const agent = db.agents.find((a) => a.id === cred.agent_id);
                    return { data: { ...cred, agents: agent }, error: null };
                  }
                  if (table === "services") {
                    const s = db.services.find((r) => r[column] === value);
                    return { data: s ? { ...s } : null, error: null };
                  }
                  throw new Error(`unexpected table ${table}`);
                },
              };
            },
          };
        },
        update(values: Row) {
          return {
            async eq(column: string, value: unknown) {
              const cred = db.credentials.find((c) => c[column] === value);
              if (cred) Object.assign(cred, values);
              return { error: null };
            },
          };
        },
      };
    },
    rpc(name: string, args: Row) {
      db.rpcCalls.push({ name, args });
      if (name === "begin_invocation") return beginInvocation(args);
      if (name === "complete_invocation") return completeInvocation(args);
      throw new Error(`unexpected rpc ${name}`);
    },
  };
}

vi.mock("@/lib/supabase/admin", () => ({ adminClient: fakeAdmin }));

vi.mock("next/server", () => ({
  after: (cb: () => unknown) => db.afterCallbacks.push(cb),
}));

import { POST } from "./route";
import { clearValidatorCache } from "@/lib/gateway/validators";

// --- Fixtures ---------------------------------------------------------------

const AGENT_KEY = "var_ak_" + "a".repeat(40);
const REVOKED_CRED_KEY = "var_ak_" + "b".repeat(40);
const EXPIRED_CRED_KEY = "var_ak_" + "c".repeat(40);
const REVOKED_AGENT_KEY = "var_ak_" + "d".repeat(40);
const DEV_KEY = "var_sk_" + "e".repeat(40);

const SERVICE_ID = "var_serv_00000000000001";
const ENDPOINT = "https://provider.example.com/run";

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

function seed() {
  db.agents.push(
    { id: "var_agnt_00000000000001", owner_id: "var_ownr_consumer", revoked_at: null },
    {
      id: "var_agnt_00000000000002",
      owner_id: "var_ownr_consumer",
      revoked_at: "2026-09-01T00:00:00Z",
    },
  );
  const cred = (id: string, key: string, agent: string, extra: Row = {}) => ({
    id,
    agent_id: agent,
    credential_type: "key",
    secret_hash: sha256(key),
    revoked_at: null,
    expires_at: null,
    last_used_at: null,
    ...extra,
  });
  db.credentials.push(
    cred("var_cred_00000000000001", AGENT_KEY, "var_agnt_00000000000001"),
    cred("var_cred_00000000000002", REVOKED_CRED_KEY, "var_agnt_00000000000001", {
      revoked_at: "2026-09-01T00:00:00Z",
    }),
    cred("var_cred_00000000000003", EXPIRED_CRED_KEY, "var_agnt_00000000000001", {
      expires_at: "2026-01-01T00:00:00Z",
    }),
    cred("var_cred_00000000000004", REVOKED_AGENT_KEY, "var_agnt_00000000000002"),
  );
  db.services.push({
    id: SERVICE_ID,
    owner_id: "var_ownr_provider",
    status: "published",
    endpoint_url: ENDPOINT,
    price_credits: 5,
    content_hash: "hash-v1",
    input_schema: {
      type: "object",
      properties: { city: { type: "string" }, email: { type: "string", format: "email" } },
      required: ["city"],
    },
    output_schema: {
      type: "object",
      properties: { temp_c: { type: "number" } },
      required: ["temp_c"],
    },
  });
}

const fetchMock = vi.fn();

function invoke({
  key = AGENT_KEY,
  idempotencyKey = "idem-1" as string | null,
  body = { service_id: SERVICE_ID, input: { city: "Lagos" } } as unknown,
} = {}) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (key) headers.Authorization = `Bearer ${key}`;
  if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
  return POST(
    new Request("http://localhost/api/v1/invoke", {
      method: "POST",
      headers,
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
}

function providerReturns(status: number, body: unknown) {
  fetchMock.mockResolvedValueOnce(
    new Response(typeof body === "string" ? body : JSON.stringify(body), {
      status,
    }),
  );
}

beforeEach(() => {
  db.credentials = [];
  db.agents = [];
  db.services = [];
  db.invocations = [];
  db.rpcCalls = [];
  db.fromCalls = [];
  db.afterCallbacks = [];
  db.failComplete = false;
  seed();
  clearValidatorCache();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const rpcNames = () => db.rpcCalls.map((c) => c.name);

// --- Tests ------------------------------------------------------------------

describe("POST /api/v1/invoke", () => {
  it("invokes the provider and records success", async () => {
    providerReturns(200, { temp_c: 31 });

    const res = await invoke();
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.output).toEqual({ temp_c: 31 });
    expect(json.request_id).toMatch(/^var_req_/);
    expect(res.headers.get("X-Varis-Request-Id")).toBe(json.request_id);
    expect(json.invocation_id).toBe(db.invocations[0].id);

    expect(db.invocations).toHaveLength(1);
    const row = db.invocations[0];
    expect(row).toMatchObject({
      status: "success",
      failure_reason: null,
      provider_status_code: 200,
      request_id: json.request_id,
      idempotency_key: "idem-1",
    });
    expect(row.provider_started_at).toEqual(expect.any(String));
    expect(row.provider_completed_at).toEqual(expect.any(String));

    // Signed over "timestamp.rawBody" with the Varis key.
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(ENDPOINT);
    expect(init.body).toBe(JSON.stringify({ city: "Lagos" }));
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(init.headers["X-Varis-Key-Id"]).toBe("test-key");
    const valid = verify(
      null,
      Buffer.from(`${init.headers["X-Varis-Timestamp"]}.${init.body}`),
      createPublicKey(publicKeyPem),
      Buffer.from(init.headers["X-Varis-Signature"], "base64"),
    );
    expect(valid).toBe(true);
  });

  it("updates last_used_at after the response, without blocking it", async () => {
    providerReturns(200, { temp_c: 31 });
    await invoke();

    expect(db.credentials[0].last_used_at).toBeNull();
    expect(db.afterCallbacks).toHaveLength(1);
    await db.afterCallbacks[0]();
    expect(db.credentials[0].last_used_at).toEqual(expect.any(String));
  });

  it("rejects an input schema violation without writing a row or calling the provider", async () => {
    const res = await invoke({
      body: { service_id: SERVICE_ID, input: { city: 42, email: "nope" } },
    });
    const json = await res.json();

    expect(res.status).toBe(400);
    expect(json.error.code).toBe("input_schema_violation");
    expect(json.request_id).toMatch(/^var_req_/);
    expect(json.invocation_id).toBeNull();
    // ajv-formats is active: the email format is enforced, not ignored.
    expect(json.error.details.map((d: { path: string }) => d.path)).toEqual(
      expect.arrayContaining(["/city", "/email"]),
    );

    expect(rpcNames()).not.toContain("begin_invocation");
    expect(db.invocations).toHaveLength(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("records schema_violation when the provider output does not match", async () => {
    providerReturns(200, { temp_c: "hot", secret_trace: "internal" });

    const res = await invoke();
    const json = await res.json();

    expect(res.status).toBe(502);
    expect(json.error.code).toBe("schema_violation");
    expect(json.invocation_id).toBe(db.invocations[0].id);
    expect(JSON.stringify(json)).not.toContain("secret_trace");
    expect(db.invocations[0]).toMatchObject({
      status: "failed",
      failure_reason: "schema_violation",
      provider_status_code: 200,
    });
  });

  it("records schema_violation when a 2xx body is not JSON", async () => {
    providerReturns(200, "<html>ok</html>");

    const res = await invoke();
    expect(res.status).toBe(502);
    expect((await res.json()).error.code).toBe("schema_violation");
    expect(db.invocations[0].failure_reason).toBe("schema_violation");
  });

  it("records provider_error on a 500 and never returns the raw body", async () => {
    providerReturns(500, { stack: "at db.query (/srv/app.js:12)" });

    const res = await invoke();
    const json = await res.json();

    expect(res.status).toBe(502);
    expect(json.error.code).toBe("provider_error");
    expect(json.request_id).toMatch(/^var_req_/);
    expect(json.invocation_id).toBe(db.invocations[0].id);
    expect(JSON.stringify(json)).not.toContain("db.query");
    expect(db.invocations[0]).toMatchObject({
      status: "failed",
      failure_reason: "provider_error",
      provider_status_code: 500,
    });
  });

  it("records timeout when the provider request aborts on the timeout signal", async () => {
    fetchMock.mockRejectedValueOnce(
      new DOMException("The operation was aborted due to timeout", "TimeoutError"),
    );

    const res = await invoke();
    const json = await res.json();

    expect(res.status).toBe(504);
    expect(json.error.code).toBe("timeout");
    expect(db.invocations[0]).toMatchObject({
      status: "failed",
      failure_reason: "timeout",
      provider_status_code: null,
    });
  });

  it("records provider_error on a network failure", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));

    const res = await invoke();
    expect(res.status).toBe(502);
    expect(db.invocations[0].failure_reason).toBe("provider_error");
  });

  it("replays the recorded outcome for a repeated Idempotency-Key without calling the provider again", async () => {
    providerReturns(200, { temp_c: 31 });

    const first = await (await invoke()).json();
    const secondRes = await invoke();
    const second = await secondRes.json();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(db.invocations).toHaveLength(1);
    expect(secondRes.status).toBe(200);
    expect(second).toMatchObject({
      request_id: first.request_id,
      invocation_id: first.invocation_id,
      status: "success",
      replayed: true,
    });
    expect(rpcNames().filter((n) => n === "complete_invocation")).toHaveLength(1);
  });

  it("replays a recorded failure with the same error code", async () => {
    providerReturns(500, "boom");

    const first = await (await invoke()).json();
    const secondRes = await invoke();
    const second = await secondRes.json();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(secondRes.status).toBe(502);
    expect(second).toMatchObject({
      error: { code: "provider_error" },
      request_id: first.request_id,
      invocation_id: first.invocation_id,
      replayed: true,
    });
  });

  it("returns 409 when the original call is still in progress", async () => {
    db.invocations.push({
      id: "var_invk_inflight000001",
      agent_id: "var_agnt_00000000000001",
      service_id: SERVICE_ID,
      request_id: "req_original",
      idempotency_key: "idem-1",
      status: "processing",
      failure_reason: null,
    });

    const res = await invoke();
    const json = await res.json();

    expect(res.status).toBe(409);
    expect(json.error.code).toBe("invocation_in_progress");
    expect(json.request_id).toBe("req_original");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects an Idempotency-Key reused for a different service", async () => {
    db.invocations.push({
      id: "var_invk_other000000001",
      agent_id: "var_agnt_00000000000001",
      service_id: "var_serv_someotherserv1",
      request_id: "req_original",
      idempotency_key: "idem-1",
      status: "success",
      failure_reason: null,
    });

    const res = await invoke();
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("idempotency_key_reuse");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects a developer API key with 403 before any lookup", async () => {
    const res = await invoke({ key: DEV_KEY });
    const json = await res.json();

    expect(res.status).toBe(403);
    expect(json.error.code).toBe("developer_key_not_allowed");
    expect(json.request_id).toMatch(/^var_req_/);
    expect(db.fromCalls).toHaveLength(0);
    expect(db.rpcCalls).toHaveLength(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects a revoked agent with 401", async () => {
    const res = await invoke({ key: REVOKED_AGENT_KEY });
    const json = await res.json();

    expect(res.status).toBe(401);
    expect(json.error.code).toBe("agent_revoked");
    expect(json.request_id).toMatch(/^var_req_/);
    expect(db.invocations).toHaveLength(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ["revoked credential", REVOKED_CRED_KEY, "credential_revoked"],
    ["expired credential", EXPIRED_CRED_KEY, "credential_expired"],
    ["unknown agent key", "var_ak_" + "z".repeat(40), "invalid_credential"],
    ["unknown prefix", "var_xx_" + "z".repeat(40), "invalid_credential"],
    ["no bearer token", "", "missing_credential"],
  ])("rejects a %s with 401", async (_label, key, code) => {
    const res = await invoke({ key });
    const json = await res.json();

    expect(res.status).toBe(401);
    expect(json.error.code).toBe(code);
    expect(json.request_id).toMatch(/^var_req_/);
    expect(db.invocations).toHaveLength(0);
    expect(db.afterCallbacks).toHaveLength(0);
  });

  it("requires an Idempotency-Key header", async () => {
    const res = await invoke({ idempotencyKey: null });
    const json = await res.json();

    expect(res.status).toBe(400);
    expect(json.error.code).toBe("idempotency_key_required");
    expect(json.request_id).toMatch(/^var_req_/);
    expect(db.rpcCalls).toHaveLength(0);
  });

  it.each([
    ["invalid JSON", "{not json", "invalid_json"],
    ["missing service_id", { input: {} }, "invalid_request"],
    ["missing input", { service_id: SERVICE_ID }, "invalid_request"],
  ])("rejects %s with 400", async (_label, body, code) => {
    const res = await invoke({ body });
    const json = await res.json();

    expect(res.status).toBe(400);
    expect(json.error.code).toBe(code);
    expect(json.request_id).toMatch(/^var_req_/);
  });

  it("returns 404 for an unknown service and writes no row", async () => {
    const res = await invoke({ body: { service_id: "var_serv_missing000000", input: {} } });
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe("service_not_found");
    expect(db.invocations).toHaveLength(0);
  });

  it("still returns the true outcome when complete_invocation throws", async () => {
    providerReturns(200, { temp_c: 31 });
    db.failComplete = true;

    const res = await invoke();
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.output).toEqual({ temp_c: 31 });
    expect(json.invocation_id).toBe(db.invocations[0].id);
    expect(db.invocations[0].status).toBe("processing");
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining("COMPLETE_INVOCATION FAILED"),
      expect.anything(),
    );
  });

  it("caches validators by content_hash and recompiles when the hash changes", async () => {
    providerReturns(200, { temp_c: 31 });
    await invoke({ idempotencyKey: "a" });

    // Same hash, different schema: the cached validator is still used.
    db.services[0].input_schema = { type: "object", required: ["zip"] };
    providerReturns(200, { temp_c: 31 });
    expect((await invoke({ idempotencyKey: "b" })).status).toBe(200);

    // New hash: the edited schema takes effect.
    db.services[0].content_hash = "hash-v2";
    const res = await invoke({ idempotencyKey: "c" });
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("input_schema_violation");
  });
});
