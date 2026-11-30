"use server";

import { serverClient } from "@/lib/supabase/server";
import { reportError } from "@/lib/error-reporting";
import {
  approveAgentConsent,
  type ConsentDecision,
  denyAgentConsent,
} from "@/lib/oauth/consent";

/**
 * Approve an agent client's connection. The user is read from the session on
 * the server, never from the form, because the approval lets the client spend
 * that user's owner's balance.
 */
export async function approveAgentAction(
  request: string,
  limits: { daily: string; perCall: string },
): Promise<ConsentDecision> {
  const supabase = await serverClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return { ok: false, error: "Your session ended. Sign in again, then start again from your client." };
  }

  try {
    return await approveAgentConsent(request, user.id, limits);
  } catch (error) {
    console.error("[oauth] approve failed", { error });
    reportError(error, { where: "oauth.approve", userId: user.id });
    return { ok: false, error: "Something went wrong. Try again." };
  }
}

/** Deny: the client is told access_denied. */
export async function denyAgentAction(request: string): Promise<ConsentDecision> {
  return denyAgentConsent(request);
}
