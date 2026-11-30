import "server-only";
import { adminClient } from "@/lib/supabase/admin";
import { reportError } from "@/lib/error-reporting";
import { centsToCredits, centsToDollarInput, CREDITS_PER_CENT, parseDollarsToCents } from "@/lib/money";
import { authorisationResponseUrl } from "@/lib/oauth/redirect";
import { type OAuthRequest, readOAuthRequest } from "@/lib/oauth/request";

// The agent consent screen's logic, at usevaris.com/a/authorisation/agent.
//
// The page receives the signed request from /v1/oauth/authorize, shows who is
// asking, collects spend limits, and on Approve creates or reuses the agent
// through approve_oauth_grant. Runs on service_role: oauth_grants has no RLS
// policies. The user id always comes from the server-side session, never from
// the form.
//
// The connection goes to the user's one owner. The MVP creates exactly one
// membership per user (members_one_per_user_idx), so there is no picker.

export type ConsentOwner = { id: string; name: string };

export type AgentConsent =
  | { state: "invalid" }
  | { state: "expired" }
  | { state: "no_owner" }
  | {
    state: "ready";
    request: OAuthRequest;
    /** The client_id's host: the part of the client's identity that can't be faked. */
    clientHost: string;
    redirectHost: string;
    owner: ConsentOwner;
    /**
     * The limits this client's agent has now, as dollar inputs, when the user
     * is reconnecting it. Null on a first connection.
     */
    existing: { daily: string; perCall: string } | null;
  };

export type ConsentDecision =
  | { ok: true; redirectTo: string }
  | { ok: false; error: string };

/** Everything the consent screen shows, for the signed request in its URL. */
export async function loadAgentConsent(
  signed: string,
  userId: string,
): Promise<AgentConsent> {
  const read = readOAuthRequest(signed);
  if (read.status !== "valid") return { state: read.status };
  const { request } = read;

  const owner = await findUserOwner(userId);
  if (!owner) return { state: "no_owner" };

  const { data: agent, error } = await adminClient()
    .from("agents")
    .select("daily_credit_limit, per_call_credit_limit")
    .eq("owner_id", owner.id)
    .eq("client_id", request.clientId)
    .is("revoked_at", null)
    .maybeSingle<{ daily_credit_limit: number | null; per_call_credit_limit: number | null }>();
  if (error) throw error;

  return {
    state: "ready",
    request,
    clientHost: new URL(request.clientId).host,
    redirectHost: new URL(request.redirectUri).host,
    owner,
    existing: agent
      ? {
        daily: creditsToLimitInput(agent.daily_credit_limit),
        perCall: creditsToLimitInput(agent.per_call_credit_limit),
      }
      : null,
  };
}

/**
 * Approve: verify the signed request again (the form can't be trusted to send
 * back what the page was given), record the grant, and send the browser back
 * to the client with a one-time code.
 */
export async function approveAgentConsent(
  signed: string,
  userId: string,
  limits: { daily: string; perCall: string },
): Promise<ConsentDecision> {
  const read = readOAuthRequest(signed);
  if (read.status !== "valid") {
    return { ok: false, error: "This request has expired. Start again from your client." };
  }
  const { request } = read;

  const daily = parseLimitDollars(limits.daily);
  const perCall = parseLimitDollars(limits.perCall);
  if (daily === undefined || perCall === undefined) {
    return { ok: false, error: "Enter each limit in dollars, such as 5 or 0.25, or leave it blank." };
  }

  const owner = await findUserOwner(userId);
  if (!owner) return { ok: false, error: "Your account has no workspace to connect." };

  const { data, error } = await adminClient()
    .rpc("approve_oauth_grant", {
      arg_user_id: userId,
      arg_owner_id: owner.id,
      arg_client_id: request.clientId,
      arg_client_name: request.clientName,
      arg_redirect_uri: request.redirectUri,
      arg_code_challenge: request.codeChallenge,
      arg_resource: request.resource,
      arg_daily_credit_limit: daily,
      arg_per_call_credit_limit: perCall,
    })
    .single<{ code: string; agent_id: string; grant_id: string }>();

  if (error || !data) {
    console.error("[oauth] approve_oauth_grant failed", { error });
    reportError(error, { where: "oauth.approve_oauth_grant" });
    return { ok: false, error: "Could not connect the client. Try again." };
  }

  return {
    ok: true,
    redirectTo: authorisationResponseUrl(request.redirectUri, { code: data.code }, request.state),
  };
}

/** Deny: back to the client with access_denied. Nothing is stored. */
export function denyAgentConsent(signed: string): ConsentDecision {
  const read = readOAuthRequest(signed);
  if (read.status !== "valid") {
    return { ok: false, error: "This request has expired. Start again from your client." };
  }
  return {
    ok: true,
    redirectTo: authorisationResponseUrl(
      read.request.redirectUri,
      { error: "access_denied", errorDescription: "The user denied the connection." },
      read.request.state,
    ),
  };
}

/**
 * A limit typed in dollars, as credits: blank is no limit (null), "5" is
 * 50,000. Undefined when it isn't a positive amount in dollars and cents.
 */
export function parseLimitDollars(input: string): number | null | undefined {
  if (input.trim() === "") return null;
  const cents = parseDollarsToCents(input);
  if (cents === null || cents <= 0) return undefined;
  const credits = centsToCredits(cents);
  // agents' limit columns are integer.
  return credits <= 2_147_483_647 ? credits : undefined;
}

/**
 * A stored limit as a dollar input. Limits set in credits before the consent
 * screen may fall between cents; those round down, so a prefilled limit is
 * never looser than the one it replaces.
 */
export function creditsToLimitInput(credits: number | null): string {
  if (credits === null) return "";
  return centsToDollarInput(Math.floor(credits / CREDITS_PER_CENT));
}

async function findUserOwner(userId: string): Promise<ConsentOwner | null> {
  const { data, error } = await adminClient()
    .from("members")
    .select("owner:owners!inner ( id, name )")
    .eq("user_id", userId)
    .order("created_at")
    .limit(1)
    .maybeSingle<{ owner: ConsentOwner }>();
  if (error) throw error;
  return data?.owner ?? null;
}
