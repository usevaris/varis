import { createHash, createPublicKey, verify } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buyerFeeCredits,
  chargeCredits,
  providerFeeCredits,
} from "@/test/fake-gateway-db";

// Env before any module under test reads it.
const { publicKeyPem } = vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { generateKeyPairSync } = require("node:crypto");
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  process.env.VARIS_SIGNING_PRIVATE_KEY = Buffer.from(
    privateKey.export({ type: "pkcs8", format: "pem" }),
  ).toString("base64");
  process.env.VARIS_SIGNING_KEY_ID = "test-key";
  process.env.FUNDING_LINK_SECRET = "test-funding-secret";
  process.env.INVOCATION_DATA_KEY_V1 = Buffer.alloc(32, 1).toString("base64");
  return {
    publicKeyPem: publicKey.export({ type: "spki", format: "pem" }) as string,
  };
});

// --- In-memory database -----------------------------------------------------
//
// Mirrors the rules the route depends on: idempotency on
// (agent_id, idempotency_key), replay returning the original row, single
// terminal transition, and the ledger's hold/settle/release cycle.
//
// The ledger mock is deliberately simple. It is here to prove the ROUTE calls
// the right functions in the right order with the right arguments. Whether the
// SQL itself is correct is the pgTAP suite's job, and duplicating that logic
// here would only test the duplicate.

type Row = Record<string, unknown>;

const db = vi.hoisted(() => ({
  credentials: [] as Row[],
  agents: [] as Row[],
  services: [] as Row[],
  invocations: [] as Row[],
  transactions: [] as Row[],
  /** owner_id -> available credits. */
  balances: {} as Record<string, number>,
  rpcCalls: [] as { name: string; args: Row }[],
  fromCalls: [] as string[],
  /** invocation_id -> stored output, as finish_invocation writes it. */
  outputs: {} as Record<string, { ciphertext: string; key_version: number }>,
  /** Makes finish_invocation fail, writing nothing, as a rolled-back transaction. */
  failFinish: false,
  /** Set to a reason code to make the hold inside begin_invocation raise. */
  holdRaises: null as string | null,
  /** What grant_first_invocation_credits returns: 0 once an owner has had one. */
  grantCredits: 0,
  afterCallbacks: [] as (() => unknown)[],
  seq: 0,
}));

function rpcResult(
  data: unknown,
  error: { message: string; details?: string } | null,
) {
  const result = { data, error };
  return {
    single: async () => result,
    // A setof function: the first row, or null when there is none.
    maybeSingle: async () => ({
      data: Array.isArray(data) ? data[0] ?? null : data,
      error,
    }),
    then: (resolve: (v: typeof result) => unknown) => resolve(result),
  };
}

function findByKey(args: Row) {
  return db.invocations.find(
    (i) =>
      i.agent_id === args.arg_agent_id &&
      i.idempotency_key === args.arg_idempotency_key,
  );
}

function findInvocationByKey(args: Row) {
  const existing = findByKey(args);
  return rpcResult(existing ? [{ ...existing }] : [], null);
}

function beginInvocation(args: Row) {
  const agent = db.agents.find((a) => a.id === args.arg_agent_id);
  if (!agent) return rpcResult(null, { message: "agent_not_found" });
  if (agent.revoked_at) return rpcResult(null, { message: "agent_revoked" });
  const service = db.services.find((s) => s.id === args.arg_service_id);
  if (!service) return rpcResult(null, { message: "service_not_found" });
  if (service.status !== "published") {
    return rpcResult(null, { message: "service_not_invocable" });
  }

  const existing = findByKey(args);
  if (existing) {
    if (
      existing.service_id !== args.arg_service_id ||
      (existing.input_hash !== null &&
        existing.input_hash !== args.arg_input_hash)
    ) {
      return rpcResult(null, { message: "idempotency_key_reuse" });
    }
    return rpcResult({ ...existing }, null);
  }

  const row: Row = {
    id: `var_invk_${String(++db.seq).padStart(14, "0")}`,
    owner_id: agent.owner_id,
    agent_id: agent.id,
    service_id: service.id,
    provider_owner_id: service.owner_id,
    request_id: args.arg_request_id,
    idempotency_key: args.arg_idempotency_key,
    input_hash: args.arg_input_hash,
    price_credits: service.price_credits,
    status: "processing",
    failure_reason: null,
    provider_status_code: null,
    provider_started_at: null,
    provider_completed_at: null,
    provider_accepted_at: null,
    progress_percent: null,
    estimated_completion_at: null,
    provider_message: null,
    output_stored: false,
    completed_at: null,
  };
  // The hold commits with the row or not at all, as in SQL.
  const holdError = holdInvocationCredits(row);
  if (holdError) return rpcResult(null, holdError);
  db.invocations.push(row);
  return rpcResult({ ...row }, null);
}

function completeInvocation(args: Row) {
  const row = db.invocations.find((i) => i.id === args.arg_invocation_id);
  if (!row) return rpcResult(null, { message: "invocation_not_found" });
  if (row.status !== "processing") {
    return rpcResult(null, { message: "invocation_already_completed" });
  }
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

// --- Ledger -----------------------------------------------------------------

function checkInvocationAllowed(args: Row) {
  const agent = db.agents.find((a) => a.id === args.arg_agent_id);
  const service = db.services.find((s) => s.id === args.arg_service_id);
  if (!agent) return rpcResult(null, { message: "agent_not_found" });
  if (!service) return rpcResult(null, { message: "service_not_found" });

  // The charge, as check_invocation_allowed returns it: price plus fee.
  const price = chargeCredits(service.price_credits as number);
  if (price === 0) {
    return rpcResult(
      [{ allowed: true, reason: null, price_credits: 0, shortfall_credits: 0 }],
      null,
    );
  }

  const perCall = agent.per_call_credit_limit as number | null;
  if (perCall !== null && perCall !== undefined && price > perCall) {
    return rpcResult(
      [{
        allowed: false,
        reason: "per_call_limit_exceeded",
        price_credits: price,
        shortfall_credits: 0,
      }],
      null,
    );
  }

  const available = db.balances[agent.owner_id as string] ?? 0;
  if (available < price) {
    return rpcResult(
      [{
        allowed: false,
        reason: "insufficient_funds",
        price_credits: price,
        shortfall_credits: price - available,
      }],
      null,
    );
  }

  return rpcResult(
    [{
      allowed: true,
      reason: null,
      price_credits: price,
      shortfall_credits: 0,
    }],
    null,
  );
}

/** The hold begin_invocation takes for a new row. Returns its error, if any. */
function holdInvocationCredits(
  invocation: Row,
): { message: string; details?: string } | null {
  if (db.holdRaises) {
    return {
      message: db.holdRaises,
      details: db.holdRaises === "insufficient_funds"
        ? String(chargeCredits(invocation.price_credits as number))
        : undefined,
    };
  }

  const price = invocation.price_credits as number;
  if (price === 0) return null;

  const fee = buyerFeeCredits(price);
  const id = `var_txn_${String(++db.seq).padStart(14, "0")}`;
  db.transactions.push({
    id,
    owner_id: invocation.owner_id,
    transaction_type: "invocation",
    credits: -(price + fee),
    gross_credits: price + fee,
    fee_credits: fee,
    status: "hold",
    invocation_id: invocation.id,
  });
  db.balances[invocation.owner_id as string] -= price + fee;
  return null;
}

function settleInvocation(args: Row) {
  const hold = db.transactions.find(
    (t) =>
      t.invocation_id === args.arg_invocation_id &&
      t.transaction_type === "invocation",
  );
  if (!hold) return rpcResult([], null);

  hold.status = "settled";

  const invocation = db.invocations.find((i) =>
    i.id === args.arg_invocation_id
  );
  // The buyer fee stays on the hold; the provider earns the price less the
  // provider fee, as settle_invocation does.
  const price = (hold.gross_credits as number) - (hold.fee_credits as number);
  const providerFee = providerFeeCredits(price);
  const earningId = `var_txn_${String(++db.seq).padStart(14, "0")}`;
  db.transactions.push({
    id: earningId,
    owner_id: invocation?.provider_owner_id,
    transaction_type: "earning",
    credits: price - providerFee,
    gross_credits: price,
    fee_credits: providerFee,
    status: "settled",
    invocation_id: args.arg_invocation_id,
  });
  return rpcResult([{
    invocation_transaction_id: hold.id,
    earning_transaction_id: earningId,
  }], null);
}

function failInvocationCredits(args: Row) {
  const hold = db.transactions.find(
    (t) =>
      t.invocation_id === args.arg_invocation_id &&
      t.transaction_type === "invocation",
  );
  if (!hold) return rpcResult(null, null);

  hold.status = "failed";
  // Releasing the hold returns the credits to the available pool.
  db.balances[hold.owner_id as string] += -(hold.credits as number);
  return rpcResult(hold.id, null);
}

/**
 * finish_invocation: settle or release, finish the row, store the output, all
 * or nothing. A row that already ended, or that the provider accepted when
 * arg_keep_if_accepted is set, comes back unchanged.
 */
function finishInvocation(args: Row) {
  const row = db.invocations.find((i) => i.id === args.arg_invocation_id);
  if (!row) return rpcResult(null, { message: "invocation_not_found" });
  if (
    row.status !== "processing" ||
    (args.arg_keep_if_accepted && row.provider_accepted_at)
  ) {
    return rpcResult({ ...row }, null);
  }
  if (db.failFinish) return rpcResult(null, { message: "connection reset" });

  if (args.arg_status === "success") settleInvocation(args);
  else failInvocationCredits(args);
  completeInvocation(args);
  if (args.arg_status === "success" && args.arg_output_ciphertext) {
    db.outputs[row.id as string] = {
      ciphertext: args.arg_output_ciphertext as string,
      key_version: args.arg_output_key_version as number,
    };
    row.output_stored = true;
  }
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
                    const cred = db.credentials.find((c) =>
                      c[column] === value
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
      if (name === "find_invocation_by_key") return findInvocationByKey(args);
      if (name === "begin_invocation") return beginInvocation(args);
      if (name === "check_invocation_allowed") {
        return checkInvocationAllowed(args);
      }
      if (name === "finish_invocation") return finishInvocation(args);
      if (name === "issue_invocation_notification_token") {
        return rpcResult(`var_nt_${"t".repeat(40)}`, null);
      }
      if (name === "accept_invocation") {
        const row = db.invocations.find((r) => r.id === args.arg_invocation_id)!;
        if (row.status === "processing" && !row.provider_accepted_at) {
          Object.assign(row, {
            provider_accepted_at: new Date().toISOString(),
            estimated_completion_at: args.arg_estimated_completion_at,
            provider_message: args.arg_provider_message,
          });
        }
        return rpcResult({ ...row }, null);
      }
      if (name === "read_invocation_output") {
        const output = db.outputs[args.arg_invocation_id as string];
        return rpcResult(output ? [output] : [], null);
      }
      if (name === "grant_first_invocation_credits") {
        return rpcResult(db.grantCredits, null);
      }
      throw new Error(`unexpected rpc ${name}`);
    },
  };
}

vi.mock("@/lib/supabase/admin", () => ({ adminClient: fakeAdmin }));

vi.mock("next/server", () => ({
  after: (cb: () => unknown) => db.afterCallbacks.push(cb),
}));

// Whether the provider's host resolves to a public address. Real DNS isn't
// reachable in tests; lib/gateway/endpoint-address.test.ts covers the check.
const endpoint = vi.hoisted(() => ({ isPublic: true }));
vi.mock("@/lib/gateway/endpoint-address", () => ({
  resolvesToPublicAddress: async () => endpoint.isPublic,
}));

vi.mock("@/lib/rate-limit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rate-limit")>()),
  hitRateLimit: (await import("@/test/fake-rate-limit")).fakeHitRateLimit,
}));

import { POST } from "./route";
import { rateLimit, resetRateLimit } from "@/test/fake-rate-limit";
import { clearValidatorCache } from "@/lib/gateway/validators";

// --- Fixtures ---------------------------------------------------------------

const AGENT_KEY = "var_ak_" + "a".repeat(40);
const REVOKED_CRED_KEY = "var_ak_" + "b".repeat(40);
const EXPIRED_CRED_KEY = "var_ak_" + "c".repeat(40);
const REVOKED_AGENT_KEY = "var_ak_" + "d".repeat(40);
// A developer signs in, so what reaches the gateway is a Supabase access
// token rather than a key. Never verified here: its JWT shape is enough for
// the route to refuse it, before any lookup.
const DEVICE_TOKEN = "var_dt_" + "f".repeat(40);
const LIMITED_AGENT_KEY = "var_ak_" + "f".repeat(40);

const CONSUMER = "var_ownr_consumer";
const SERVICE_ID = "var_serv_00000000000001";
const FREE_SERVICE_ID = "var_serv_00000000000002";
const ENDPOINT = "https://provider.example.com/run";
// 10 cents, which charges 10.25 with the buyer fee and earns the provider 9
// after the provider fee.
const PRICE = 1_000;
const CHARGE = 1_025;

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

function seed() {
  db.agents.push(
    {
      id: "var_agnt_00000000000001",
      owner_id: CONSUMER,
      revoked_at: null,
      per_call_credit_limit: null,
      daily_credit_limit: null,
    },
    {
      id: "var_agnt_00000000000002",
      owner_id: CONSUMER,
      revoked_at: "2026-09-01T00:00:00Z",
      per_call_credit_limit: null,
      daily_credit_limit: null,
    },
    {
      id: "var_agnt_00000000000003",
      owner_id: CONSUMER,
      revoked_at: null,
      // Exactly the service price, without the fee, so every paid call
      // trips it: the limit is checked against the charge.
      per_call_credit_limit: PRICE,
      daily_credit_limit: null,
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
    cred(
      "var_cred_00000000000002",
      REVOKED_CRED_KEY,
      "var_agnt_00000000000001",
      {
        revoked_at: "2026-09-01T00:00:00Z",
      },
    ),
    cred(
      "var_cred_00000000000003",
      EXPIRED_CRED_KEY,
      "var_agnt_00000000000001",
      {
        expires_at: "2026-01-01T00:00:00Z",
      },
    ),
    cred(
      "var_cred_00000000000004",
      REVOKED_AGENT_KEY,
      "var_agnt_00000000000002",
    ),
    cred(
      "var_cred_00000000000005",
      LIMITED_AGENT_KEY,
      "var_agnt_00000000000003",
    ),
  );

  const schemas = {
    input_schema: {
      type: "object",
      properties: {
        city: { type: "string" },
        email: { type: "string", format: "email" },
      },
      required: ["city"],
    },
    output_schema: {
      type: "object",
      properties: { temp_c: { type: "number" } },
      required: ["temp_c"],
    },
  };

  db.services.push(
    {
      id: SERVICE_ID,
      owner_id: "var_ownr_provider",
      status: "published",
      endpoint_url: ENDPOINT,
      method: "POST",
      price_credits: PRICE,
      content_hash: "hash-v1",
      ...schemas,
    },
    {
      id: FREE_SERVICE_ID,
      owner_id: "var_ownr_provider",
      status: "published",
      endpoint_url: ENDPOINT,
      method: "POST",
      price_credits: 0,
      content_hash: "free-v1",
      ...schemas,
    },
  );

  db.balances[CONSUMER] = 10_000;
}

const fetchMock = vi.fn();

function invoke({
  key = AGENT_KEY,
  idempotencyKey = "idem-1" as string | null,
  body = { service_id: SERVICE_ID, input: { city: "Lagos" } } as unknown,
} = {}) {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (key) headers.Authorization = `Bearer ${key}`;
  if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
  return POST(
    new Request("http://localhost/api/v1/invocations", {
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
  resetRateLimit();
  endpoint.isPublic = true;
  db.credentials = [];
  db.agents = [];
  db.services = [];
  db.invocations = [];
  db.transactions = [];
  db.balances = {};
  db.rpcCalls = [];
  db.fromCalls = [];
  db.afterCallbacks = [];
  db.outputs = {};
  db.failFinish = false;
  db.holdRaises = null;
  db.grantCredits = 0;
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
const txnOfType = (type: string) =>
  db.transactions.filter((t) => t.transaction_type === type);

// --- Tests ------------------------------------------------------------------

describe("POST /api/v1/invocations", () => {
  it("counts each call against the agent", async () => {
    providerReturns(200, { temp_c: 21 });
    await invoke();
    expect(rateLimit.calls).toHaveLength(1);
    expect(rateLimit.calls[0]!.name).toBe("invoke");
    expect(rateLimit.calls[0]!.subject).toBe(db.agents[0]!.id);
  });

  it("answers 429 with Retry-After past the limit, without calling the provider or the ledger", async () => {
    rateLimit.allowed = false;
    const res = await invoke();
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("30");
    expect((await res.json()).error.code).toBe("rate_limited");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(db.invocations).toEqual([]);
    expect(db.transactions).toEqual([]);
  });

  // --- The happy path -------------------------------------------------------

  it("invokes the provider, records success, and settles the ledger", async () => {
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

    // Signed over "timestamp.invocationId.method.pathAndQuery.rawBody" with
    // the Varis key (D18), naming the invocation in its own header too.
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(ENDPOINT);
    expect(init.method).toBe("POST");
    expect(init.body).toBe(JSON.stringify({ city: "Lagos" }));
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(init.headers["X-Varis-Key-Id"]).toBe("test-key");
    const invocationId = init.headers["X-Varis-Invocation-Id"];
    expect(invocationId).toBe(row.id);
    const valid = verify(
      null,
      Buffer.from(
        `${init.headers["X-Varis-Timestamp"]}.${invocationId}.POST./run.${init.body}`,
      ),
      createPublicKey(publicKeyPem),
      Buffer.from(init.headers["X-Varis-Signature"], "base64"),
    );
    expect(valid).toBe(true);
  });

  // A GET service gets the input as a sorted query string, no body, and a
  // signature over the path and query it was actually sent.
  it("calls a GET service with the input in the query string", async () => {
    db.services[0].method = "GET";
    providerReturns(200, { temp_c: 31 });

    const res = await invoke({
      body: {
        service_id: SERVICE_ID,
        input: { email: "ada@example.com", city: "Port Harcourt" },
      },
    });
    expect(res.status).toBe(200);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${ENDPOINT}?city=Port+Harcourt&email=ada%40example.com`);
    expect(init.method).toBe("GET");
    expect(init.body).toBeUndefined();
    expect(init.headers["Content-Type"]).toBeUndefined();

    const signed = (pathAndQuery: string) =>
      verify(
        null,
        Buffer.from(
          `${init.headers["X-Varis-Timestamp"]}.${
            init.headers["X-Varis-Invocation-Id"]
          }.GET.${pathAndQuery}.`,
        ),
        createPublicKey(publicKeyPem),
        Buffer.from(init.headers["X-Varis-Signature"], "base64"),
      );
    expect(signed("/run?city=Port+Harcourt&email=ada%40example.com")).toBe(true);
    // A captured request replayed with a different query does not verify.
    expect(signed("/run?city=Abuja&email=ada%40example.com")).toBe(false);
  });

  // The order is the whole design: nothing is charged before the row exists,
  // nothing is called before the credits are reserved, and the money, the row,
  // and the output are final together.
  it("runs the ledger in order: find, allowed, begin with its hold, token, provider, finish", async () => {
    providerReturns(200, { temp_c: 31 });
    await invoke();

    expect(rpcNames()).toEqual([
      "find_invocation_by_key",
      "check_invocation_allowed",
      "begin_invocation",
      "issue_invocation_notification_token",
      "finish_invocation",
    ]);

    // begin_invocation took the hold, which settle then found.
    expect(db.transactions.find((t) => t.transaction_type === "invocation"))
      .toMatchObject({ status: "settled", credits: -CHARGE });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("settles the charge with the buyer fee on it and pays the provider the price less the provider fee", async () => {
    providerReturns(200, { temp_c: 31 });
    await invoke();

    const charge = txnOfType("invocation")[0];
    expect(charge).toMatchObject({
      owner_id: CONSUMER,
      credits: -CHARGE,
      gross_credits: CHARGE,
      fee_credits: 25,
      status: "settled",
      invocation_id: db.invocations[0].id,
    });

    const earning = txnOfType("earning")[0];
    expect(earning).toMatchObject({
      owner_id: "var_ownr_provider",
      gross_credits: PRICE,
      fee_credits: 100,
      credits: 900,
      status: "settled",
    });

    expect(db.balances[CONSUMER]).toBe(10_000 - CHARGE);
  });

  it("updates last_used_at after the response, without blocking it", async () => {
    providerReturns(200, { temp_c: 31 });
    await invoke();

    expect(db.credentials[0].last_used_at).toBeNull();
    expect(db.afterCallbacks).toHaveLength(1);
    await db.afterCallbacks[0]();
    expect(db.credentials[0].last_used_at).toEqual(expect.any(String));
  });

  // --- Funding --------------------------------------------------------------

  it("returns 402 with the shortfall and writes NOTHING when the balance is short", async () => {
    db.balances[CONSUMER] = 50;

    const res = await invoke();
    const json = await res.json();

    expect(res.status).toBe(402);
    expect(json.error.code).toBe("insufficient_funds");
    // Short by the charge, fee included, not the bare price.
    expect(json.error.shortfall_credits).toBe(CHARGE - 50);
    expect(json.error.funding_url).toEqual(expect.stringContaining("http"));

    // The point of the pre-check: an unfundable call leaves no trace anywhere.
    // Invocations are visible to the PROVIDER, and a consumer's empty balance
    // has no business in a provider's service log.
    expect(db.invocations).toHaveLength(0);
    expect(db.transactions).toHaveLength(0);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(rpcNames()).toEqual([
      "find_invocation_by_key",
      "check_invocation_allowed",
      "grant_first_invocation_credits",
    ]);
    expect(json.error).not.toHaveProperty("granted_credits");
  });

  it("returns the grant variant of 402 on an owner's first paid call", async () => {
    db.balances[CONSUMER] = 0;
    db.grantCredits = 20_000;

    const res = await invoke();
    const json = await res.json();

    expect(res.status).toBe(402);
    expect(json.error).toMatchObject({
      code: "insufficient_funds",
      granted_credits: 20_000,
      shortfall_credits: 0,
      funding_url: expect.stringContaining("http"),
    });
    expect(json.error.message).toContain("we've added a $2.00 credit");
    expect(json.error.message).toContain("It expires in 30 minutes.");
    expect(db.invocations).toHaveLength(0);
  });

  it("returns 403 and writes nothing when a spend limit blocks the call", async () => {
    const res = await invoke({ key: LIMITED_AGENT_KEY });
    const json = await res.json();

    expect(res.status).toBe(403);
    expect(json.error.code).toBe("forbidden");
    expect(json.error.message).toEqual(
      expect.stringContaining("per-call limit"),
    );

    expect(db.invocations).toHaveLength(0);
    expect(db.transactions).toHaveLength(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  // The pre-check holds no lock, so a concurrent call can take the credits
  // between the two. Rare, real, and the hold is the authoritative check.
  it("returns 402 and leaves no row when the hold loses a race the pre-check passed", async () => {
    db.holdRaises = "insufficient_funds";

    const res = await invoke();
    const json = await res.json();

    expect(res.status).toBe(402);
    expect(json.error.code).toBe("insufficient_funds");
    expect(json.error.shortfall_credits).toBe(CHARGE);

    // The hold rolls the row back with it: nothing in the provider's log, and
    // a same-key retry after a top-up starts clean.
    expect(db.invocations).toHaveLength(0);
    expect(db.transactions).toHaveLength(0);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(rpcNames()).not.toContain("settle_invocation");

    db.holdRaises = null;
    providerReturns(200, { temp_c: 31 });
    const retry = await invoke();

    expect(retry.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("charges nothing and touches no ledger function for a free service", async () => {
    providerReturns(200, { temp_c: 31 });

    const res = await invoke({
      body: { service_id: FREE_SERVICE_ID, input: { city: "Lagos" } },
    });

    expect(res.status).toBe(200);
    expect(db.transactions).toHaveLength(0);
    expect(db.balances[CONSUMER]).toBe(10_000);
    // begin_invocation still runs; its hold decides to write nothing.
    expect(rpcNames()).toContain("begin_invocation");
  });

  // --- Provider failures ----------------------------------------------------

  it("releases the hold and writes no earning when the provider fails", async () => {
    providerReturns(500, { stack: "at db.query (/srv/app.js:12)" });

    const res = await invoke();
    const json = await res.json();

    expect(res.status).toBe(502);
    expect(json.error.code).toBe("provider_error");
    expect(JSON.stringify(json)).not.toContain("db.query");

    expect(rpcNames()).toContain("finish_invocation");
    expect(txnOfType("invocation")[0].status).toBe("failed");
    expect(txnOfType("earning")).toHaveLength(0);
    // The consumer gets their credits back.
    expect(db.balances[CONSUMER]).toBe(10_000);

    expect(db.invocations[0]).toMatchObject({
      status: "failed",
      failure_reason: "provider_error",
      provider_status_code: 500,
    });
  });

  it("records schema_violation when the provider output does not match", async () => {
    providerReturns(200, { temp_c: "hot", secret_trace: "internal" });

    const res = await invoke();
    const json = await res.json();

    expect(res.status).toBe(502);
    expect(json.error.code).toBe("schema_violation");
    expect(JSON.stringify(json)).not.toContain("secret_trace");
    expect(txnOfType("earning")).toHaveLength(0);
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

  it("records timeout when the provider request aborts on the timeout signal", async () => {
    fetchMock.mockRejectedValueOnce(
      new DOMException(
        "The operation was aborted due to timeout",
        "TimeoutError",
      ),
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

  // A provider saying "I ran out of time" is a timeout however it is
  // delivered. The distinction matters because failure reasons drive
  // automatic reversal.
  it.each([408, 504])(
    "maps a provider %i to timeout, not provider_error",
    async (status) => {
      providerReturns(status, { error: "too slow" });

      const res = await invoke();
      expect(res.status).toBe(504);
      expect((await res.json()).error.code).toBe("timeout");
      expect(db.invocations[0].failure_reason).toBe("timeout");
    },
  );

  it("never calls an endpoint that resolves to a private address, and refunds the hold", async () => {
    endpoint.isPublic = false;

    const res = await invoke();
    expect(res.status).toBe(502);
    expect((await res.json()).error.code).toBe("provider_error");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(db.invocations[0].failure_reason).toBe("provider_error");
    expect(txnOfType("invocation")[0].status).toBe("failed");
    expect(db.balances[CONSUMER]).toBe(10_000);
  });

  it("records provider_error on a network failure", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));

    const res = await invoke();
    expect(res.status).toBe(502);
    expect(db.invocations[0].failure_reason).toBe("provider_error");
  });

  // --- Idempotency ----------------------------------------------------------

  it("replays the recorded outcome without calling the provider or the ledger again", async () => {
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
      output: { temp_c: 31 },
    });

    // The charge is not taken twice.
    expect(txnOfType("invocation")).toHaveLength(1);
    expect(txnOfType("earning")).toHaveLength(1);
    expect(db.balances[CONSUMER]).toBe(10_000 - CHARGE);
    expect(rpcNames().filter((n) => n === "finish_invocation")).toHaveLength(1);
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

  it("returns 202 with Retry-After when the original call is still in progress", async () => {
    db.invocations.push({
      id: "var_invk_inflight000001",
      agent_id: "var_agnt_00000000000001",
      service_id: SERVICE_ID,
      request_id: "req_original",
      idempotency_key: "idem-1",
      input_hash: null,
      price_credits: PRICE,
      status: "processing",
      failure_reason: null,
    });

    const res = await invoke();
    const json = await res.json();

    expect(res.status).toBe(202);
    expect(res.headers.get("Retry-After")).toBe("30");
    expect(json).toMatchObject({
      invocation_id: "var_invk_inflight000001",
      status: "in_progress",
      replayed: true,
      retry_after_seconds: 30,
      request_id: "req_original",
    });
    expect(json.instruction).toContain("GET /v1/invocations/var_invk_inflight000001");
    // Not accepted yet, so there's no progress to report.
    expect(json).not.toHaveProperty("provider_message");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects an Idempotency-Key reused for a different service", async () => {
    db.invocations.push({
      id: "var_invk_other000000001",
      agent_id: "var_agnt_00000000000001",
      service_id: "var_serv_someotherserv1",
      request_id: "req_original",
      idempotency_key: "idem-1",
      price_credits: PRICE,
      status: "success",
      failure_reason: null,
    });

    const res = await invoke();
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("conflict");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  // --- Credentials ----------------------------------------------------------
  //
  // Every auth failure is 401 or 403 with a code from the closed enum. The
  // database raises a richer vocabulary (agent_revoked, credential_expired)
  // and that stays in the logs: a caller branches on a small stable set, and
  // an agent's response to all of these is identical anyway.

  it("rejects a device token with 403 before any lookup", async () => {
    const res = await invoke({ key: DEVICE_TOKEN });
    const json = await res.json();

    expect(res.status).toBe(403);
    expect(json.error.code).toBe("forbidden");
    expect(json.error.message).toEqual(expect.stringContaining("agent"));
    expect(json.request_id).toMatch(/^var_req_/);
    expect(db.fromCalls).toHaveLength(0);
    expect(db.rpcCalls).toHaveLength(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects an OAuth access token with 403 before any lookup: it works on /v1/mcp only", async () => {
    const res = await invoke({ key: "var_oat_" + "o".repeat(40) });
    const json = await res.json();

    expect(res.status).toBe(403);
    expect(json.error.code).toBe("forbidden");
    expect(json.error.message).toEqual(expect.stringContaining("MCP"));
    expect(db.fromCalls).toHaveLength(0);
    expect(db.rpcCalls).toHaveLength(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ["revoked agent", REVOKED_AGENT_KEY],
    ["revoked credential", REVOKED_CRED_KEY],
    ["expired credential", EXPIRED_CRED_KEY],
    ["unknown agent key", "var_ak_" + "z".repeat(40)],
    ["unknown prefix", "var_xx_" + "z".repeat(40)],
    ["retired developer key", "var_sk_" + "e".repeat(40)],
    ["Supabase access token", "eyJhbGci.eyJzdWIi.c2lnbmF0dXJl"],
    ["no bearer token", ""],
  ])("rejects a %s with 401 and writes nothing", async (_label, key) => {
    const res = await invoke({ key });
    const json = await res.json();

    expect(res.status).toBe(401);
    expect(json.error.code).toBe("unauthorized");
    expect(json.request_id).toMatch(/^var_req_/);
    expect(db.invocations).toHaveLength(0);
    expect(db.transactions).toHaveLength(0);
    expect(db.rpcCalls).toHaveLength(0);
  });

  // --- Request shape --------------------------------------------------------

  it("requires an Idempotency-Key header", async () => {
    const res = await invoke({ idempotencyKey: null });
    const json = await res.json();

    expect(res.status).toBe(400);
    expect(json.error.code).toBe("invalid_request");
    expect(json.error.message).toEqual(
      expect.stringContaining("Idempotency-Key"),
    );
    expect(db.rpcCalls).toHaveLength(0);
  });

  it.each([
    ["invalid JSON", "{not json"],
    ["missing service_id", { input: {} }],
  ])("rejects %s with 400", async (_label, body) => {
    const res = await invoke({ body });
    const json = await res.json();

    expect(res.status).toBe(400);
    expect(json.error.code).toBe("invalid_request");
    expect(json.request_id).toMatch(/^var_req_/);
  });

  // A service with no input: the agent leaves input out, and the provider
  // gets {} (as a POST body) or no query string (as a GET).
  it.each(["POST", "GET"])(
    "treats a missing input as {} for a %s service with no input",
    async (method) => {
      db.services[0].method = method;
      db.services[0].input_schema = { type: "object", properties: {} };
      providerReturns(200, { temp_c: 20 });

      const res = await invoke({ body: { service_id: SERVICE_ID } });
      expect(res.status).toBe(200);

      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe(ENDPOINT);
      expect(init.body).toBe(method === "POST" ? "{}" : undefined);
    },
  );

  it("rejects a missing input when the service requires fields", async () => {
    const res = await invoke({ body: { service_id: SERVICE_ID } });
    const json = await res.json();

    expect(res.status).toBe(400);
    expect(json.error.code).toBe("input_schema_violation");
    expect(JSON.stringify(json.error.details)).toContain("city");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects an input schema violation without writing a row or calling the provider", async () => {
    const res = await invoke({
      body: { service_id: SERVICE_ID, input: { city: 42, email: "nope" } },
    });
    const json = await res.json();

    expect(res.status).toBe(400);
    expect(json.error.code).toBe("input_schema_violation");
    expect(json.invocation_id).toBeUndefined();
    // ajv-formats is active: the email format is enforced, not ignored.
    expect(json.error.details.map((d: { path: string }) => d.path)).toEqual(
      expect.arrayContaining(["/city", "/email"]),
    );

    expect(rpcNames()).not.toContain("begin_invocation");
    expect(db.invocations).toHaveLength(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns 404 for an unknown service and writes no row", async () => {
    const res = await invoke({
      body: { service_id: "var_serv_missing000000", input: {} },
    });
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe("not_found");
    expect(db.invocations).toHaveLength(0);
  });

  // --- Degraded paths -------------------------------------------------------

  it("still returns the true outcome when finish_invocation fails, and changes nothing", async () => {
    providerReturns(200, { temp_c: 31 });
    db.failFinish = true;

    const res = await invoke();
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.output).toEqual({ temp_c: 31 });
    // One transaction, so nothing moved: the row and its hold stay for the
    // sweeper, nobody is paid yet, and the consumer's credits are only
    // briefly unavailable.
    expect(db.invocations[0].status).toBe("processing");
    expect(txnOfType("invocation")[0].status).toBe("hold");
    expect(txnOfType("earning")).toHaveLength(0);
    expect(db.outputs).toEqual({});
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining("FINISH_INVOCATION FAILED"),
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
