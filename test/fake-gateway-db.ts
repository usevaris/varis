// An in-memory stand-in for the gateway's database, shared by the
// invokeService and MCP route tests. Mock adminClient with it:
//
//   vi.mock("@/lib/supabase/admin", async () => ({
//     adminClient: (await import("@/test/fake-gateway-db")).fakeAdmin,
//   }));
//
// It mirrors only what the callers depend on: credential lookup, the service
// and invocation rows, and the ledger's find, allowed, begin (with its hold),
// token, accept, and finish cycle, with stored outputs.
// Whether the SQL is correct is the pgTAP suite's job.
//
// app/api/v1/invoke/route.test.ts keeps its own, fuller copy.

import { createHash } from "node:crypto";

type Row = Record<string, unknown>;

export const db = {
  credentials: [] as Row[],
  agents: [] as Row[],
  services: [] as Row[],
  invocations: [] as Row[],
  /** invocation_id -> stored output, as finish_invocation writes it. */
  outputs: {} as Record<
    string,
    { ciphertext: string; key_version: number; read_at: number | null; expires_at: number }
  >,
  /** owner_id -> available credits. */
  balances: {} as Record<string, number>,
  /** Owners that have had their first-action grant. */
  grantedOwners: new Set<string>(),
  /** invocation_id -> the raw notification token issued for it. */
  notificationTokens: {} as Record<string, string>,
  rpcCalls: [] as string[],
  /** rpc name -> the error it returns instead of running. */
  rpcErrors: {} as Record<string, { message: string; code?: string }>,
  seq: 0,
};

export const CONSUMER = "var_ownr_consumer000001";
export const PROVIDER = "var_ownr_provider000001";
export const AGENT_ID = "var_agnt_00000000000001";
export const LIMITED_AGENT_ID = "var_agnt_00000000000002";
export const AGENT_KEY = "var_ak_" + "a".repeat(40);
export const REVOKED_AGENT_KEY = "var_ak_" + "b".repeat(40);
export const DEVICE_TOKEN = "var_dt_" + "c".repeat(40);
export const OAUTH_TOKEN = "var_oat_" + "d".repeat(40);
export const EXPIRED_OAUTH_TOKEN = "var_oat_" + "e".repeat(40);
export const SERVICE_ID = "var_serv_00000000000001";
export const ENDPOINT = "https://provider.example.com/weather";
export const PRICE = 500;

/** private.buyer_fee_credits: 2.5% of the price, rounded down to the whole credit. */
export function buyerFeeCredits(priceCredits: number): number {
  return Math.floor(priceCredits * 25 / 1000);
}

/** private.provider_fee_credits: 10% of the price, rounded down to the whole credit. */
export function providerFeeCredits(priceCredits: number): number {
  return Math.floor(priceCredits * 10 / 100);
}

/** What one call to a service charges, the buyer fee included. */
export const chargeCredits = (priceCredits: number) =>
  priceCredits + buyerFeeCredits(priceCredits);

/** private.first_action_grant_credits: $2. */
export const FIRST_ACTION_GRANT_CREDITS = 20_000;

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

const HOUR = 3_600_000;

export function resetDb() {
  db.credentials = [
    {
      id: "var_cred_00000000000001",
      agent_id: AGENT_ID,
      credential_type: "key",
      secret_hash: sha256(AGENT_KEY),
      revoked_at: null,
      expires_at: null,
    },
    {
      id: "var_cred_00000000000002",
      agent_id: AGENT_ID,
      credential_type: "key",
      secret_hash: sha256(REVOKED_AGENT_KEY),
      revoked_at: "2026-09-01T00:00:00Z",
      expires_at: null,
    },
    {
      id: "var_cred_00000000000003",
      agent_id: AGENT_ID,
      credential_type: "oauth",
      secret_hash: sha256(OAUTH_TOKEN),
      revoked_at: null,
      expires_at: new Date(Date.now() + 3_600_000).toISOString(),
    },
    {
      id: "var_cred_00000000000004",
      agent_id: AGENT_ID,
      credential_type: "oauth",
      secret_hash: sha256(EXPIRED_OAUTH_TOKEN),
      revoked_at: null,
      expires_at: "2026-09-01T00:00:00Z",
    },
  ];
  db.agents = [
    {
      id: AGENT_ID,
      owner_id: CONSUMER,
      revoked_at: null,
      per_call_credit_limit: null,
    },
    {
      id: LIMITED_AGENT_ID,
      owner_id: CONSUMER,
      revoked_at: null,
      // Below the price, so every paid call trips it.
      per_call_credit_limit: 1,
    },
  ];
  db.services = [{
    id: SERVICE_ID,
    owner_id: PROVIDER,
    status: "published",
    endpoint_url: ENDPOINT,
    method: "POST",
    price_credits: PRICE,
    content_hash: "hash-v1",
    input_schema: {
      type: "object",
      properties: { city: { type: "string" } },
      required: ["city"],
    },
    output_schema: {
      type: "object",
      properties: { temp_c: { type: "number" } },
      required: ["temp_c"],
    },
  }];
  db.invocations = [];
  db.outputs = {};
  db.notificationTokens = {};
  db.balances = { [CONSUMER]: 10_000 };
  // A funded consumer has had its grant: tests of the first paid call clear
  // this.
  db.grantedOwners = new Set([CONSUMER]);
  db.rpcCalls = [];
  db.rpcErrors = {};
  db.seq = 0;
}

type RpcError = { message: string; details?: string } | null;

function rpcResult(data: unknown, error: RpcError = null) {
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

const findAgent = (id: unknown) => db.agents.find((a) => a.id === id);
const findService = (id: unknown) => db.services.find((s) => s.id === id);
const findInvocation = (id: unknown) => db.invocations.find((i) => i.id === id);
const findByKey = (args: Row) =>
  db.invocations.find(
    (i) =>
      i.agent_id === args.arg_agent_id &&
      i.idempotency_key === args.arg_idempotency_key,
  );

const RPC: Record<string, (args: Row) => ReturnType<typeof rpcResult>> = {
  check_invocation_allowed(args) {
    const agent = findAgent(args.arg_agent_id)!;
    const price = chargeCredits(
      findService(args.arg_service_id)!.price_credits as number,
    );
    const verdict = (reason: string | null, shortfall = 0) =>
      rpcResult([{
        allowed: reason === null,
        reason,
        price_credits: price,
        shortfall_credits: shortfall,
      }]);
    const perCall = agent.per_call_credit_limit as number | null;
    if (price > 0 && perCall !== null && price > perCall) {
      return verdict("per_call_limit_exceeded");
    }
    const available = db.balances[agent.owner_id as string] ?? 0;
    if (price > available) return verdict("insufficient_funds", price - available);
    return verdict(null);
  },

  find_invocation_by_key(args) {
    const existing = findByKey(args);
    return rpcResult(existing ? [{ ...existing }] : []);
  },

  // Holds the credits for a new row in the same step. A failed hold leaves
  // no row, as the rollback does in SQL.
  begin_invocation(args) {
    const existing = findByKey(args);
    if (existing) {
      if (
        existing.service_id !== args.arg_service_id ||
        (existing.input_hash !== null &&
          existing.input_hash !== args.arg_input_hash)
      ) {
        return rpcResult(null, { message: "idempotency_key_reuse" });
      }
      return rpcResult({ ...existing });
    }
    const agent = findAgent(args.arg_agent_id)!;
    const priceCredits = findService(args.arg_service_id)!
      .price_credits as number;
    const charge = chargeCredits(priceCredits);
    if (priceCredits > 0) {
      const perCall = agent.per_call_credit_limit as number | null;
      if (perCall !== null && charge > perCall) {
        return rpcResult(null, { message: "per_call_limit_exceeded" });
      }
      const available = db.balances[agent.owner_id as string] ?? 0;
      if (charge > available) {
        return rpcResult(null, {
          message: "insufficient_funds",
          details: String(charge - available),
        });
      }
      db.balances[agent.owner_id as string] -= charge;
    }
    const row = {
      id: `var_invk_${String(++db.seq).padStart(14, "0")}`,
      agent_id: args.arg_agent_id,
      service_id: args.arg_service_id,
      idempotency_key: args.arg_idempotency_key,
      input_hash: args.arg_input_hash,
      request_id: args.arg_request_id,
      owner_id: agent.owner_id,
      agent_owner_id: agent.owner_id,
      price_credits: priceCredits,
      status: "processing",
      failure_reason: null,
      provider_accepted_at: null,
      progress_percent: null,
      estimated_completion_at: null,
      provider_message: null,
      output_stored: false,
      completed_at: null,
    };
    db.invocations.push(row);
    return rpcResult({ ...row });
  },

  issue_invocation_notification_token(args) {
    const token = `var_nt_${"t".repeat(39)}${db.seq}`;
    db.notificationTokens[args.arg_invocation_id as string] = token;
    return rpcResult(token);
  },

  // The first acceptance of a processing row counts; the row comes back in
  // any state.
  accept_invocation(args) {
    const invocation = findInvocation(args.arg_invocation_id)!;
    if (invocation.status === "processing" && !invocation.provider_accepted_at) {
      Object.assign(invocation, {
        provider_accepted_at: new Date().toISOString(),
        estimated_completion_at: args.arg_estimated_completion_at,
        provider_message: args.arg_provider_message,
      });
    }
    return rpcResult({ ...invocation });
  },

  // Settles or releases, finishes the row, and stores the output, once.
  finish_invocation(args) {
    const invocation = findInvocation(args.arg_invocation_id)!;
    if (
      invocation.status !== "processing" ||
      (args.arg_keep_if_accepted && invocation.provider_accepted_at)
    ) {
      return rpcResult({ ...invocation });
    }
    if (args.arg_status === "failed") {
      db.balances[invocation.owner_id as string] += chargeCredits(
        invocation.price_credits as number,
      );
    }
    invocation.status = args.arg_status;
    invocation.failure_reason = args.arg_failure_reason ?? null;
    invocation.completed_at = new Date().toISOString();
    if (args.arg_status === "success" && args.arg_output_ciphertext) {
      const delivered = args.arg_output_delivered === true;
      db.outputs[invocation.id as string] = {
        ciphertext: args.arg_output_ciphertext as string,
        key_version: args.arg_output_key_version as number,
        read_at: delivered ? Date.now() : null,
        expires_at: Date.now() + (delivered ? 1 : 24) * HOUR,
      };
      invocation.output_stored = true;
    }
    return rpcResult({ ...invocation });
  },

  // The invocation a token belongs to, or no row. Deleting a token from
  // db.notificationTokens stands in for its expiry.
  authenticate_invocation_notification(args) {
    const id = args.arg_invocation_id as string;
    const token = db.notificationTokens[id];
    const invocation = findInvocation(id);
    if (!token || !invocation || sha256(token) !== args.arg_token_hash) {
      return rpcResult([]);
    }
    return rpcResult([{ ...invocation }]);
  },

  // A processing row takes the report, and is accepted if it wasn't; the row
  // comes back in any state.
  record_invocation_progress(args) {
    const invocation = findInvocation(args.arg_invocation_id)!;
    if (invocation.status === "processing") {
      const now = new Date().toISOString();
      invocation.last_provider_notification_at = now;
      invocation.provider_accepted_at ??= now;
      invocation.progress_percent = args.arg_progress_percent ??
        invocation.progress_percent;
      invocation.estimated_completion_at = args.arg_estimated_completion_at ??
        invocation.estimated_completion_at;
      invocation.provider_message = args.arg_provider_message ??
        invocation.provider_message;
    }
    return rpcResult({ ...invocation });
  },

  // Each read counts: the first cuts the output's life to an hour.
  read_invocation_output(args) {
    const output = db.outputs[args.arg_invocation_id as string];
    if (!output || output.expires_at <= Date.now()) return rpcResult([]);
    output.read_at ??= Date.now();
    output.expires_at = Math.min(output.expires_at, Date.now() + HOUR);
    return rpcResult([
      { ciphertext: output.ciphertext, key_version: output.key_version },
    ]);
  },

  // Once per owner, and only when the grant covers the charge.
  grant_first_invocation_credits(args) {
    const owner = args.arg_owner_id as string;
    const available = db.balances[owner] ?? 0;
    if (
      db.grantedOwners.has(owner) ||
      available + FIRST_ACTION_GRANT_CREDITS < (args.arg_charge_credits as number)
    ) {
      return rpcResult(0);
    }
    db.grantedOwners.add(owner);
    db.balances[owner] = available + FIRST_ACTION_GRANT_CREDITS;
    return rpcResult(FIRST_ACTION_GRANT_CREDITS);
  },

  search_services: () =>
    rpcResult(
      db.services.map((s) => ({
        ...s,
        price_credits: chargeCredits(s.price_credits as number),
        slug: "weather",
        name: "Weather",
        description: "Current weather for a city.",
        instructions: "Pass the city's full name, not a code.",
        service_type: "api",
        version: "1.0.0",
        provider_name: "Provider",
        categories: ["weather"],
        created_at: "2026-10-01T00:00:00Z",
        updated_at: "2026-10-01T00:00:00Z",
        rank: 1,
      })),
    ),
};

export function fakeAdmin() {
  return {
    from(table: string) {
      return {
        select: () => ({
          eq: (column: string, value: unknown) => ({
            async maybeSingle() {
              if (table === "agent_credentials") {
                const cred = db.credentials.find((c) => c[column] === value);
                if (!cred) return { data: null, error: null };
                return {
                  data: { ...cred, agents: findAgent(cred.agent_id) },
                  error: null,
                };
              }
              if (table === "services") {
                const service = db.services.find((s) => s[column] === value);
                return { data: service ? { ...service } : null, error: null };
              }
              if (table === "invocations") {
                const row = db.invocations.find((r) => r[column] === value);
                return { data: row ? { ...row } : null, error: null };
              }
              throw new Error(`unexpected table ${table}`);
            },
          }),
        }),
        update: () => ({ eq: async () => ({ error: null }) }),
      };
    },
    rpc(name: string, args: Row) {
      db.rpcCalls.push(name);
      if (db.rpcErrors[name]) return rpcResult(null, db.rpcErrors[name]);
      const handler = RPC[name];
      if (!handler) throw new Error(`unexpected rpc ${name}`);
      return handler(args);
    },
  };
}
