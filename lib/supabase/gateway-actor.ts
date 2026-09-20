import "server-only";
import { createHash } from "node:crypto";
import { after } from "next/server";
import { adminClient } from "@/lib/supabase/admin";

/**
 * Resolves the bearer token on an API request to the actor it acts as.
 *
 * Deliberately separate from lib/supabase/actor.ts. That one resolves a
 * dashboard user from a cookie session. This one resolves a machine credential
 * from the Authorization header. Merging them would let one path's rules leak
 * into the other.
 *
 * Two actor kinds, because the two credentials answer different questions:
 *
 *   agent      "which agent is spending, against whose balance?"
 *   developer  "which human is managing services, and may they?"
 *
 * Routes do not call resolveApiActor directly. They call requireAgentActor or
 * requireDeveloperActor, which assert the kind and return the narrow type. A
 * route that forgets to assert cannot compile against the union.
 *
 * Every agent credential type resolves through agent_credentials and returns
 * the same AgentActor, so the gateway cannot tell an API key from an OAuth
 * token. OAuth adds a prefix to AGENT_CREDENTIAL_PREFIXES and nothing else
 * changes.
 */

export type AgentActor = {
  kind: "agent";
  agentId: string;
  ownerId: string;
  credentialId: string;
};

export type DeveloperActor = {
  kind: "developer";
  ownerId: string;
  credentialId: string;
  scopes: string[];
};

export type ApiActor = AgentActor | DeveloperActor;

export type ApiActorErrorCode =
  | "missing_credential"
  | "invalid_credential"
  | "wrong_credential_type"
  | "insufficient_scope"
  | "credential_revoked"
  | "credential_expired"
  | "agent_revoked"
  | "internal_error";

export type ApiActorFailure = {
  ok: false;
  status: 401 | 403 | 500;
  code: ApiActorErrorCode;
  message: string;
};

export type ApiActorResult = { ok: true; actor: ApiActor } | ApiActorFailure;
export type AgentActorResult =
  | { ok: true; actor: AgentActor }
  | ApiActorFailure;
export type DeveloperActorResult =
  | { ok: true; actor: DeveloperActor }
  | ApiActorFailure;

/**
 * Token prefix to the credential_type it must resolve to. A var_ak_ token that
 * somehow matches an oauth row is rejected rather than trusted.
 */
const AGENT_CREDENTIAL_PREFIXES: Record<string, "key"> = {
  var_ak_: "key",
};

/** Developer keys manage services. They never invoke and never spend. */
const DEVELOPER_KEY_PREFIX = "var_sk_";

/**
 * Scope strings as stored in developer_keys.scopes. Enforced here even though
 * the dashboard does not yet let anyone choose them, so exposing that choice
 * later is a UI change and nothing more.
 */
export const SCOPES = {
  servicesWrite: "services:write",
  transactionsRead: "transactions:read",
} as const;

type AgentCredentialRow = {
  id: string;
  credential_type: "key" | "oauth";
  revoked_at: string | null;
  expires_at: string | null;
  agents: { id: string; owner_id: string; revoked_at: string | null };
};

type DeveloperKeyRow = {
  id: string;
  owner_id: string;
  scopes: string[] | null;
  revoked_at: string | null;
  expires_at: string | null;
};

function fail(
  status: 401 | 403 | 500,
  code: ApiActorErrorCode,
  message: string,
): ApiActorFailure {
  return { ok: false, status, code, message };
}

/** Must match private.hash_secret: SHA-256 hex of the full token. */
function hashSecret(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

function bearerToken(authorization: string | null): string | null {
  if (!authorization) return null;
  const match = /^Bearer\s+(\S+)\s*$/i.exec(authorization);
  return match ? match[1] : null;
}

/** Resolves any recognised credential. Prefer the require* helpers below. */
export async function resolveApiActor(
  authorization: string | null,
): Promise<ApiActorResult> {
  const token = bearerToken(authorization);
  if (!token) {
    return fail(401, "missing_credential", "A bearer token is required.");
  }

  if (token.startsWith(DEVELOPER_KEY_PREFIX)) {
    return resolveDeveloperKey(token);
  }

  const prefix = Object.keys(AGENT_CREDENTIAL_PREFIXES).find((p) =>
    token.startsWith(p)
  );
  if (prefix) {
    return resolveAgentCredential(token, prefix);
  }

  return fail(401, "invalid_credential", "Unrecognized credential.");
}

async function resolveAgentCredential(
  token: string,
  prefix: string,
): Promise<ApiActorResult> {
  const admin = adminClient();
  const { data, error } = await admin
    .from("agent_credentials")
    .select(
      "id, credential_type, revoked_at, expires_at, agents!inner(id, owner_id, revoked_at)",
    )
    .eq("secret_hash", hashSecret(token))
    .maybeSingle<AgentCredentialRow>();

  if (error) {
    console.error("[api] agent credential lookup failed", error);
    return fail(500, "internal_error", "Could not verify the credential.");
  }

  if (!data || data.credential_type !== AGENT_CREDENTIAL_PREFIXES[prefix]) {
    return fail(401, "invalid_credential", "Unrecognized credential.");
  }

  if (data.revoked_at) {
    return fail(401, "credential_revoked", "This credential has been revoked.");
  }

  if (data.expires_at && Date.parse(data.expires_at) <= Date.now()) {
    return fail(401, "credential_expired", "This credential has expired.");
  }

  if (data.agents.revoked_at) {
    return fail(401, "agent_revoked", "This agent has been revoked.");
  }

  touchLastUsed("agent_credentials", data.id);

  return {
    ok: true,
    actor: {
      kind: "agent",
      agentId: data.agents.id,
      ownerId: data.agents.owner_id,
      credentialId: data.id,
    },
  };
}

async function resolveDeveloperKey(token: string): Promise<ApiActorResult> {
  const admin = adminClient();
  const { data, error } = await admin
    .from("developer_keys")
    .select("id, owner_id, scopes, revoked_at, expires_at")
    .eq("secret_hash", hashSecret(token))
    .maybeSingle<DeveloperKeyRow>();

  if (error) {
    console.error("[api] developer key lookup failed", error);
    return fail(500, "internal_error", "Could not verify the credential.");
  }

  if (!data) {
    return fail(401, "invalid_credential", "Unrecognized credential.");
  }

  if (data.revoked_at) {
    return fail(401, "credential_revoked", "This key has been revoked.");
  }

  if (data.expires_at && Date.parse(data.expires_at) <= Date.now()) {
    return fail(401, "credential_expired", "This key has expired.");
  }

  touchLastUsed("developer_keys", data.id);

  return {
    ok: true,
    actor: {
      kind: "developer",
      ownerId: data.owner_id,
      credentialId: data.id,
      // A null scopes column means no scopes, never all scopes. Failing closed
      // matters more than tolerating a row the dashboard wrote incorrectly.
      scopes: data.scopes ?? [],
    },
  };
}

/**
 * Resolves an agent key for the execution gateway. A developer key here is a
 * 403: the credential is valid, it is not permitted for this operation.
 */
export async function requireAgentActor(
  authorization: string | null,
): Promise<AgentActorResult> {
  const result = await resolveApiActor(authorization);
  if (!result.ok) return result;

  if (result.actor.kind !== "agent") {
    return fail(
      403,
      "wrong_credential_type",
      "Developer API keys cannot invoke services. Use an agent key.",
    );
  }

  return { ok: true, actor: result.actor };
}

/**
 * Resolves a developer key for management operations and checks its scopes.
 *
 * Pass every scope the operation needs. All must be present; there is no
 * partial success.
 */
export async function requireDeveloperActor(
  authorization: string | null,
  requiredScopes: string[],
): Promise<DeveloperActorResult> {
  const result = await resolveApiActor(authorization);
  if (!result.ok) return result;

  if (result.actor.kind !== "developer") {
    return fail(
      403,
      "wrong_credential_type",
      "Agent keys cannot manage services. Use a developer API key.",
    );
  }

  const actor = result.actor;
  const missing = requiredScopes.filter((s) => !actor.scopes.includes(s));
  if (missing.length > 0) {
    return fail(
      403,
      "insufficient_scope",
      `This key is missing the ${missing.join(", ")} scope.`,
    );
  }

  return { ok: true, actor };
}

/**
 * Runs after the response is sent. A failed write is logged and never fails
 * the request.
 */
function touchLastUsed(
  table: "agent_credentials" | "developer_keys",
  credentialId: string,
) {
  after(async () => {
    try {
      const { error } = await adminClient()
        .from(table)
        .update({ last_used_at: new Date().toISOString() })
        .eq("id", credentialId);
      if (error) throw error;
    } catch (err) {
      console.error("[api] last_used_at update failed", {
        table,
        credentialId,
        err,
      });
    }
  });
}
