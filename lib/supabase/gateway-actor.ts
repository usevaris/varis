import "server-only";
import { hashSecret } from "@/lib/crypto/secret-hash";
import { after } from "next/server";
import { adminClient } from "@/lib/supabase/admin";
import { reportError } from "@/lib/error-reporting";
import {
  AGENT_KEY_PREFIX,
  DEVICE_TOKEN_PREFIX,
  OAUTH_ACCESS_TOKEN_PREFIX,
} from "@/lib/constants";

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
 *   developer  Authorization: Bearer var_dt_...
 *              X-Varis-Owner-Identifier: var_ownr_...
 *
 * The prefix says which is which, so nothing about the request is declared
 * twice and the two can never disagree.
 *
 * There is no developer API key, and no Supabase session reaches this file.
 * The dashboard's session lives in cookies and resolves through
 * lib/supabase/actor.ts. The CLI signs the human in with the device flow
 * (`varis login`), which issues a device token for that machine, and records
 * the owner they chose (`varis init`) in varis.json. `varis publish` sends
 * both. A management call therefore always names a real person, so every
 * write records who made it, from the dashboard or the CLI alike.
 *
 * Authorization for a developer is not carried by the credential. The device
 * token proves who the human is and nothing more; the members row for
 * (user, owner) decides whether they may act for that owner and what they may
 * do. A token for a user with no membership in the named owner is a 403, not
 * a 401: the credential is fine, the relationship is not.
 *
 * Naming: resolve... identifies the caller; require... identifies them and
 * rejects the wrong kind, so a route gets the narrow type it needs.
 *
 *   requireAgent                     agent credential only: the execution
 *                                    gateway, and with allowOAuth the MCP
 *                                    server
 *   requireDeveloperWithMembership   device token and owner header, checked
 *                                    against members: publishing, updating
 *   requireStandaloneDeveloper       device token only, no owner: listing
 *                                    owners, logging out
 *   resolveAgentOrDeveloper          either kind: discovery, which serves
 *                                    both and narrows on actor.kind itself
 *
 * Every agent credential type resolves through agent_credentials and returns
 * the same AgentActor, so the gateway cannot tell an API key from an OAuth
 * token. The one difference is where an OAuth token works: it was issued for
 * the MCP server as its resource (RFC 8707), so it is refused everywhere
 * unless the caller passes allowOAuth, which only the MCP route does.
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
   * The acting human, from the device token. Pass this as created_by_user_id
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
const AGENT_CREDENTIAL_PREFIXES: Record<string, "key" | "oauth"> = {
  [AGENT_KEY_PREFIX]: "key",
  // An OAuth access token, issued by /v1/oauth/token for the MCP server.
  [OAUTH_ACCESS_TOKEN_PREFIX]: "oauth",
};

export type ResolveOptions = {
  /**
   * Accept OAuth access tokens. Only the MCP route passes this: the token's
   * resource is the MCP server, and it works nowhere else.
   */
  allowOAuth?: boolean;
};

/**
 * A device token expires this long after its last use. Mirrors the column
 * default on device_tokens.expires_at.
 */
const DEVICE_TOKEN_LIFETIME_MS = 180 * 24 * 60 * 60 * 1000;

/**
 * Sliding expiry is written at most this often, so a busy CLI costs one write
 * a day rather than one per request.
 */
const DEVICE_TOKEN_TOUCH_INTERVAL_MS = 24 * 60 * 60 * 1000;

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
  /** Installing and updating skills on agents: spends the owner's credits. */
  skillsInstall: "skills:install",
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
  admin: [PERMISSIONS.servicesWrite, PERMISSIONS.transactionsRead, PERMISSIONS.skillsInstall],
  member: [PERMISSIONS.servicesWrite, PERMISSIONS.transactionsRead, PERMISSIONS.skillsInstall],
};

type DeviceTokenRow = {
  id: string;
  user_id: string;
  revoked_at: string | null;
  expires_at: string;
  last_used_at: string | null;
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

function readBearerToken(headers: Headers): string | null {
  const authorization = headers.get("authorization");
  if (!authorization) return null;
  const match = /^Bearer\s+(\S+)\s*$/i.exec(authorization);
  return match ? match[1] : null;
}

function readHeader(headers: Headers, name: string): string | null {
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
export async function resolveAgentOrDeveloper(
  headers: Headers,
  options: ResolveOptions = {},
): Promise<ApiActorResult> {
  const token = readBearerToken(headers);
  if (!token) {
    // An owner identifier with no bearer token is a half-configured CLI rather
    // than an anonymous call, and saying so points at the fix.
    if (readHeader(headers, OWNER_HEADER)) {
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
  if (prefix === OAUTH_ACCESS_TOKEN_PREFIX && !options.allowOAuth) {
    // Answered from the prefix, before any lookup.
    return fail(
      403,
      "wrong_credential_type",
      "OAuth access tokens work on the MCP server only. Use an agent key here.",
    );
  }

  if (prefix) {
    return resolveAgentFromKey(token, prefix);
  }

  if (token.startsWith(DEVICE_TOKEN_PREFIX)) {
    return resolveDeveloperWithMembership(token, readHeader(headers, OWNER_HEADER));
  }

  // A retired var_sk_ developer key, a Supabase access token, or a typo.
  return fail(401, "invalid_credential", "Unrecognized credential.");
}

async function resolveAgentFromKey(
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
    reportError(error, { where: "actor.agent_credential_lookup" });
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

  stampAgentCredentialLastUsed(data.id);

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
async function resolveDeveloperWithMembership(
  deviceToken: string,
  ownerId: string | null,
): Promise<ApiActorResult> {
  if (!ownerId) {
    return fail(
      401,
      "missing_owner",
      "X-Varis-Owner-Identifier is required alongside a device token. Run `varis init` to pick an owner.",
    );
  }

  const resolved = await resolveStandaloneDeveloper(deviceToken);
  if (!resolved.ok) return resolved;

  const { userId } = resolved.developer;

  const { data: membership, error: membershipError } = await adminClient()
    .from("members")
    .select("role")
    .eq("user_id", userId)
    .eq("owner_id", ownerId)
    .maybeSingle<{ role: string }>();

  if (membershipError) {
    console.error("[api] membership lookup failed", membershipError);
    reportError(membershipError, {
      where: "actor.membership_lookup",
      userId,
      ownerId,
    });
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
      userId,
      ownerId,
      role: membership.role,
    });
    reportError(new Error(`Unknown member role: ${membership.role}`), {
      where: "actor.unknown_member_role",
      userId,
      ownerId,
    });
    return fail(403, "insufficient_role", "This membership cannot act.");
  }

  slideDeviceTokenExpiry(resolved.tokenRow);

  return {
    ok: true,
    actor: {
      kind: "developer",
      userId,
      ownerId,
      role: membership.role,
    },
  };
}

/** A developer identified by their device token, with no owner in play. */
export type StandaloneDeveloper = {
  userId: string;
  /** The token on this request. Logout revokes exactly this one. */
  deviceTokenId: string;
};

export type StandaloneDeveloperResult =
  | { ok: true; developer: StandaloneDeveloper }
  | ApiActorFailure;

/**
 * The developer a device token belongs to, if the token is still good:
 * known, not revoked, not expired. No owner, no membership.
 *
 * Shared by resolveDeveloperWithMembership, which adds the membership check,
 * and requireStandaloneDeveloper. Returns the token row too, for the caller
 * to slide its expiry once the whole request is accepted.
 */
async function resolveStandaloneDeveloper(
  deviceToken: string,
): Promise<
  | { ok: true; developer: StandaloneDeveloper; tokenRow: DeviceTokenRow }
  | ApiActorFailure
> {
  const { data: token, error } = await adminClient()
    .from("device_tokens")
    .select("id, user_id, revoked_at, expires_at, last_used_at")
    .eq("token_hash", hashSecret(deviceToken))
    .maybeSingle<DeviceTokenRow>();

  if (error) {
    console.error("[api] device token lookup failed", error);
    reportError(error, { where: "actor.device_token_lookup" });
    return fail(500, "internal_error", "Could not verify the credential.");
  }

  // Unknown, revoked, and expired all have the same fix, and each message
  // names it.
  if (!token) {
    return fail(
      401,
      "invalid_credential",
      "Unrecognized device token. Run `varis login`.",
    );
  }

  if (token.revoked_at) {
    return fail(
      401,
      "credential_revoked",
      "This machine was signed out. Run `varis login`.",
    );
  }

  if (Date.parse(token.expires_at) <= Date.now()) {
    return fail(
      401,
      "credential_expired",
      "This device token expired due to inactivity. Run `varis login`.",
    );
  }

  return {
    ok: true,
    developer: { userId: token.user_id, deviceTokenId: token.id },
    tokenRow: token,
  };
}

function isMemberRole(role: string): role is MemberRole {
  return role in ROLE_PERMISSIONS;
}

/**
 * For CLI routes that act on the person rather than for an owner: listing the
 * owners they belong to, before `varis init` has picked one, and signing this
 * machine out. X-Varis-Owner-Identifier is ignored.
 *
 * Accepts only a device token. An agent key is a 403, the same answer
 * requireDeveloperWithMembership gives it.
 */
export async function requireStandaloneDeveloper(
  headers: Headers,
): Promise<StandaloneDeveloperResult> {
  const token = readBearerToken(headers);
  if (!token) {
    return fail(
      401,
      "missing_credential",
      "A device token is required. Run `varis login`.",
    );
  }

  if (Object.keys(AGENT_CREDENTIAL_PREFIXES).some((p) => token.startsWith(p))) {
    return fail(
      403,
      "wrong_credential_type",
      "Agent keys cannot act for a developer. Send a device token from `varis login`.",
    );
  }

  if (!token.startsWith(DEVICE_TOKEN_PREFIX)) {
    return fail(401, "invalid_credential", "Unrecognized credential.");
  }

  const resolved = await resolveStandaloneDeveloper(token);
  if (!resolved.ok) return resolved;

  slideDeviceTokenExpiry(resolved.tokenRow);

  return { ok: true, developer: resolved.developer };
}

/**
 * Resolves an agent credential for the execution gateway. A device token here
 * is a 403: the credential may be valid, it is not permitted for this
 * operation. So is an OAuth access token, unless options.allowOAuth.
 */
export async function requireAgent(
  headers: Headers,
  options: ResolveOptions = {},
): Promise<AgentActorResult> {
  // Answered from the prefix, before the resolver runs, so a device token
  // costs no lookup on an endpoint it can never use.
  const token = readBearerToken(headers);
  if (token?.startsWith(DEVICE_TOKEN_PREFIX)) {
    return fail(
      403,
      "wrong_credential_type",
      "A device token cannot invoke services. Use an agent.",
    );
  }

  const result = await resolveAgentOrDeveloper(headers, options);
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
export async function requireDeveloperWithMembership(
  headers: Headers,
  requiredPermissions: Permission[],
): Promise<DeveloperActorResult> {
  const result = await resolveAgentOrDeveloper(headers);
  if (!result.ok) return result;

  if (result.actor.kind !== "developer") {
    return fail(
      403,
      "wrong_credential_type",
      "Agent keys cannot manage services. Send a device token from `varis login` and X-Varis-Owner-Identifier.",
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
 * Records use of a device token and slides its expiry to 180 days from now.
 *
 * At most once a day: skipped when last_used_at is under a day old, so a CLI
 * publishing all day writes once. Runs after the response is sent, and a
 * failed write is logged and never fails the request. The worst case is a
 * token that expires a day earlier than it would have.
 */
function slideDeviceTokenExpiry(token: DeviceTokenRow) {
  const lastUsed = token.last_used_at ? Date.parse(token.last_used_at) : 0;
  if (Date.now() - lastUsed < DEVICE_TOKEN_TOUCH_INTERVAL_MS) return;

  after(async () => {
    const now = Date.now();
    try {
      const { error } = await adminClient()
        .from("device_tokens")
        .update({
          last_used_at: new Date(now).toISOString(),
          expires_at: new Date(now + DEVICE_TOKEN_LIFETIME_MS).toISOString(),
        })
        .eq("id", token.id)
        // A token revoked between the check and this write stays revoked
        // with its old expiry. Revocation wins.
        .is("revoked_at", null);
      if (error) throw error;
    } catch (err) {
      console.error("[api] device token touch failed", {
        deviceTokenId: token.id,
        err,
      });
      reportError(err, {
        where: "actor.device_token_touch",
        userId: token.user_id,
      });
    }
  });
}

/**
 * Runs after the response is sent. A failed write is logged and never fails
 * the request.
 */
function stampAgentCredentialLastUsed(credentialId: string) {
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
      reportError(err, { where: "actor.agent_credential_touch" });
    }
  });
}
