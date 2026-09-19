import "server-only";
import { createHash } from "node:crypto";
import { after } from "next/server";
import { adminClient } from "@/lib/supabase/admin";

/**
 * Resolves the bearer token on a gateway request to the agent it spends as.
 *
 * Deliberately separate from lib/supabase/actor.ts. That one resolves a
 * dashboard user from a cookie session. This one resolves a machine credential
 * from the Authorization header. Merging them would let one path's rules leak
 * into the other.
 *
 * Every credential type resolves through agent_credentials and returns the
 * same GatewayActor, so the gateway cannot tell an API key from an OAuth token.
 * OAuth adds a prefix to CREDENTIAL_PREFIXES and nothing else changes.
 */

export type GatewayActor = {
  agentId: string;
  ownerId: string;
  credentialId: string;
};

export type GatewayActorErrorCode =
  | "missing_credential"
  | "invalid_credential"
  | "developer_key_not_allowed"
  | "credential_revoked"
  | "credential_expired"
  | "agent_revoked"
  | "internal_error";

export type GatewayActorResult =
  | { ok: true; actor: GatewayActor }
  | {
    ok: false;
    status: 401 | 403 | 500;
    code: GatewayActorErrorCode;
    message: string;
  };

/**
 * Token prefix to the credential_type it must resolve to. A var_ak_ token that
 * somehow matches an oauth row is rejected rather than trusted.
 */
const CREDENTIAL_PREFIXES: Record<string, "key"> = {
  var_ak_: "key",
};

/** Developer keys manage services. They never invoke and never spend. */
const DEVELOPER_KEY_PREFIX = "var_sk_";

type CredentialRow = {
  id: string;
  credential_type: "key" | "oauth";
  revoked_at: string | null;
  expires_at: string | null;
  agents: { id: string; owner_id: string; revoked_at: string | null };
};

function fail(
  status: 401 | 403 | 500,
  code: GatewayActorErrorCode,
  message: string,
): GatewayActorResult {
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

export async function resolveGatewayActor(
  authorization: string | null,
): Promise<GatewayActorResult> {
  const token = bearerToken(authorization);
  if (!token) {
    return fail(401, "missing_credential", "A bearer token is required.");
  }

  // Before any lookup: a developer key is refused on its prefix alone.
  if (token.startsWith(DEVELOPER_KEY_PREFIX)) {
    return fail(
      403,
      "developer_key_not_allowed",
      "Developer API keys cannot invoke services. Use an agent key.",
    );
  }

  const prefix = Object.keys(CREDENTIAL_PREFIXES).find((p) =>
    token.startsWith(p)
  );
  if (!prefix) {
    return fail(401, "invalid_credential", "Unrecognized credential.");
  }

  const admin = adminClient();
  const { data, error } = await admin
    .from("agent_credentials")
    .select(
      "id, credential_type, revoked_at, expires_at, agents!inner(id, owner_id, revoked_at)",
    )
    .eq("secret_hash", hashSecret(token))
    .maybeSingle<CredentialRow>();

  if (error) {
    console.error("[gateway] credential lookup failed", error);
    return fail(500, "internal_error", "Could not verify agent's credential.");
  }

  if (!data || data.credential_type !== CREDENTIAL_PREFIXES[prefix]) {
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

  touchLastUsed(data.id);

  return {
    ok: true,
    actor: {
      agentId: data.agents.id,
      ownerId: data.agents.owner_id,
      credentialId: data.id,
    },
  };
}

/**
 * Runs after the response is sent. A failed write is logged and never fails
 * the invocation.
 */
function touchLastUsed(credentialId: string) {
  after(async () => {
    try {
      const { error } = await adminClient()
        .from("agent_credentials")
        .update({ last_used_at: new Date().toISOString() })
        .eq("id", credentialId);
      if (error) throw error;
    } catch (err) {
      console.error("[gateway] last_used_at update failed", {
        credentialId,
        err,
      });
    }
  });
}
