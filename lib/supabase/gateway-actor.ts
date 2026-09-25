import "server-only";
import { createHash } from "node:crypto";
import { after } from "next/server";
import { adminClient } from "@/lib/supabase/admin";

/**
 * Resolves the credentials on an API request to the actor it acts as.
 *
 * Deliberately separate from lib/supabase/actor.ts. That one resolves a
 * dashboard user from a cookie session. This one resolves a caller from
 * request headers. Merging them would let one path's rules leak into the
 * other.
 *
 * Two actor kinds, because the two credentials answer different questions:
 *
 *   agent      "which agent is spending, against whose balance?"
 *   developer  "which human is managing services, for which owner, and may
 *              they?"
 *
 * Both arrive as a bearer token, because that is the header every HTTP client
 * already knows how to set:
 *
 *   agent      Authorization: Bearer var_ak_...
 *   developer  Authorization: Bearer <Supabase access token>
 *              X-Varis-Owner-Identifier: var_ownr_...
 *
 * The token itself says which is which. An agent key carries a var_ prefix; an
 * access token is a JWT. Nothing about the request needs to be declared twice,
 * so the two can never disagree.
 *
 * There is no developer API key. The CLI signs the human in (`varis login`),
 * stores the access token on their machine, and records the owner they chose
 * (`varis init`) in varis.json. `varis publish` sends both. That means a
 * management call always names a real person, so every write can record who
 * made it whether it came from the dashboard or the CLI — the same thing the
 * dashboard already gets from its session.
 *
 * Authorization for a developer is not carried by the credential. The access
 * token proves who the human is and nothing more; the members row for
 * (user, owner) decides whether they may act for that owner and what they may
 * do. A token for a user with no membership in the named owner is a 403, not
 * a 401: the credential is fine, the relationship is not.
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

/** Mirrors the check constraint on members.role. */
export type MemberRole = "admin" | "member";

export type AgentActor = {
  kind: "agent";
  agentId: string;
  ownerId: string;
  credentialId: string;
};

export type DeveloperActor = {
  kind: "developer";
  /**
   * The acting human, from the access token. Pass this as created_by_user_id
   * on anything this call writes, so a row published from the CLI is
   * attributed exactly like one published from the dashboard.
   */
  userId: string;
  ownerId: string;
  role: MemberRole;
};

export type ApiActor = AgentActor | DeveloperActor;

export type ApiActorErrorCode =
  | "missing_credential"
  | "invalid_credential"
  | "wrong_credential_type"
  | "missing_owner"
  | "not_a_member"
  | "insufficient_role"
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

/** Lowercase, because Headers.get is case-insensitive. */
const OWNER_HEADER = "x-varis-owner-identifier";

/**
 * What a management operation needs, checked against the actor's role.
 *
 * These were scopes stamped into a developer key. They are now derived from
 * the membership, which means revoking someone's access is one row in members
 * rather than a hunt for keys they minted.
 */
export const PERMISSIONS = {
  servicesWrite: "services:write",
  transactionsRead: "transactions:read",
} as const;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

/**
 * Role to what it may do.
 *
 * Both roles hold both permissions today: a member of a workspace is a
 * developer, and a developer who cannot publish is not one. The table exists
 * because the permissions that will split the roles are owner-level rather
 * than service-level — billing, membership, deleting the owner — and those
 * arrive as a line here rather than as an auth redesign.
 *
 * Unknown role values are not in this map, so an unexpected value fails closed
 * rather than falling through to a permissive default.
 */
const ROLE_PERMISSIONS: Record<MemberRole, readonly Permission[]> = {
  admin: [PERMISSIONS.servicesWrite, PERMISSIONS.transactionsRead],
  member: [PERMISSIONS.servicesWrite, PERMISSIONS.transactionsRead],
};

type AgentCredentialRow = {
  id: string;
  credential_type: "key" | "oauth";
  revoked_at: string | null;
  expires_at: string | null;
  agents: { id: string; owner_id: string; revoked_at: string | null };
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

function bearerToken(headers: Headers): string | null {
  const authorization = headers.get("authorization");
  if (!authorization) return null;
  const match = /^Bearer\s+(\S+)\s*$/i.exec(authorization);
  return match ? match[1] : null;
}

/**
 * Three non-empty base64url segments: a JWT, which is the only shape a
 * Supabase access token comes in.
 *
 * This is a routing test, not a validation. It picks which resolver runs;
 * whether the token is genuine, unexpired and signed by us is Supabase's
 * answer, and a token that passes this and nothing else is still a 401.
 *
 * Checking the shape rather than "not an agent prefix" keeps a typo out of
 * Supabase and keeps the error honest: a retired var_sk_ key is an
 * unrecognized credential, not an expired session.
 */
function looksLikeAccessToken(token: string): boolean {
  return /^[\w-]+\.[\w-]+\.[\w-]+$/.test(token);
}

function header(headers: Headers, name: string): string | null {
  const value = headers.get(name)?.trim();
  return value ? value : null;
}

/**
 * Resolves any recognised credential. Prefer the require* helpers below.
 *
 * Takes the whole Headers rather than the Authorization value, because the
 * developer credential is two headers: the bearer token says who, the owner
 * identifier says for whom.
 */
export async function resolveApiActor(
  headers: Headers,
): Promise<ApiActorResult> {
  const token = bearerToken(headers);
  if (!token) {
    // An owner identifier with no bearer token is a half-configured CLI rather
    // than an anonymous call, and saying so points at the fix.
    if (header(headers, OWNER_HEADER)) {
      return fail(
        401,
        "missing_credential",
        "X-Varis-Owner-Identifier was sent without a bearer token. Run `varis login`.",
      );
    }
    return fail(401, "missing_credential", "A bearer token is required.");
  }

  const prefix = Object.keys(AGENT_CREDENTIAL_PREFIXES).find((p) =>
    token.startsWith(p)
  );
  if (prefix) {
    return resolveAgentCredential(token, prefix);
  }

  if (looksLikeAccessToken(token)) {
    return resolveDeveloper(token, header(headers, OWNER_HEADER));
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

  touchCredentialLastUsed(data.id);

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

/**
 * Two questions, in order: who is this, and may they act for that owner.
 *
 * The owner id is caller-supplied and therefore never trusted on its own. It
 * only survives because the members lookup below pairs it with the user the
 * token resolved to. Sending someone else's owner id gets the same answer as
 * sending one that does not exist.
 */
async function resolveDeveloper(
  accessToken: string,
  ownerId: string | null,
): Promise<ApiActorResult> {
  if (!ownerId) {
    return fail(
      401,
      "missing_owner",
      "X-Varis-Owner-Identifier is required alongside an access token. Run `varis init` to pick an owner.",
    );
  }

  const admin = adminClient();

  // Passing the token explicitly is what makes this a verification rather than
  // a session read: supabase-js sends it to /auth/v1/user, which checks the
  // signature and the expiry and returns the user it was minted for. The admin
  // client's own service key never authenticates the call.
  const { data: userData, error: userError } = await admin.auth.getUser(
    accessToken,
  );

  if (userError) {
    // An expired or tampered token lands here. Both are the caller's problem
    // and neither deserves a distinct code: the CLI's answer to both is to
    // sign in again.
    return fail(
      401,
      "invalid_credential",
      "This access token is invalid or has expired. Run `varis login`.",
    );
  }

  const user = userData?.user;
  if (!user) {
    return fail(401, "invalid_credential", "Unrecognized credential.");
  }

  const { data: membership, error: membershipError } = await admin
    .from("members")
    .select("role")
    .eq("user_id", user.id)
    .eq("owner_id", ownerId)
    .maybeSingle<{ role: string }>();

  if (membershipError) {
    console.error("[api] membership lookup failed", membershipError);
    return fail(500, "internal_error", "Could not verify the credential.");
  }

  // One message for "no such owner" and for "not your owner". A caller who
  // guesses owner ids learns nothing from the difference, and a legitimate
  // caller has the same fix either way.
  if (!membership) {
    return fail(
      403,
      "not_a_member",
      `You are not a member of ${ownerId}. Run \`varis init\` to pick an owner you belong to.`,
    );
  }

  if (!isMemberRole(membership.role)) {
    console.error("[api] unknown member role", {
      userId: user.id,
      ownerId,
      role: membership.role,
    });
    return fail(403, "insufficient_role", "This membership cannot act.");
  }

  return {
    ok: true,
    actor: {
      kind: "developer",
      userId: user.id,
      ownerId,
      role: membership.role,
    },
  };
}

function isMemberRole(role: string): role is MemberRole {
  return role in ROLE_PERMISSIONS;
}

/**
 * Resolves an agent key for the execution gateway. A developer access token
 * here is a 403: the credential is valid, it is not permitted for this
 * operation.
 */
export async function requireAgentActor(
  headers: Headers,
): Promise<AgentActorResult> {
  // Answered from the token's shape, before the resolver runs, so an access
  // token costs no round trip to Supabase on an endpoint it can never use.
  const token = bearerToken(headers);
  if (token && looksLikeAccessToken(token)) {
    return fail(
      403,
      "wrong_credential_type",
      "A developer access token cannot invoke services. Use an agent key.",
    );
  }

  const result = await resolveApiActor(headers);
  if (!result.ok) return result;

  if (result.actor.kind !== "agent") {
    return fail(
      403,
      "wrong_credential_type",
      "Only an agent key can invoke services.",
    );
  }

  return { ok: true, actor: result.actor };
}

/**
 * Resolves a developer for management operations and checks their role against
 * what the operation needs.
 *
 * Pass every permission the operation needs. All must be present; there is no
 * partial success.
 */
export async function requireDeveloperActor(
  headers: Headers,
  requiredPermissions: Permission[],
): Promise<DeveloperActorResult> {
  const result = await resolveApiActor(headers);
  if (!result.ok) return result;

  if (result.actor.kind !== "developer") {
    return fail(
      403,
      "wrong_credential_type",
      "Agent keys cannot manage services. Send a developer access token and X-Varis-Owner-Identifier.",
    );
  }

  const actor = result.actor;
  const granted = ROLE_PERMISSIONS[actor.role];
  const missing = requiredPermissions.filter((p) => !granted.includes(p));
  if (missing.length > 0) {
    return fail(
      403,
      "insufficient_role",
      `A ${actor.role} of this owner cannot ${missing.join(", ")}.`,
    );
  }

  return { ok: true, actor };
}

/**
 * Runs after the response is sent. A failed write is logged and never fails
 * the request.
 *
 * Agent credentials only. A developer's access token is Supabase's to track,
 * and there is no row here to stamp.
 */
function touchCredentialLastUsed(credentialId: string) {
  after(async () => {
    try {
      const { error } = await adminClient()
        .from("agent_credentials")
        .update({ last_used_at: new Date().toISOString() })
        .eq("id", credentialId);
      if (error) throw error;
    } catch (err) {
      console.error("[api] last_used_at update failed", {
        credentialId,
        err,
      });
    }
  });
}
