// GET /a/github/setup: the publishing app's setup URL.
//
// GitHub sends a creator here after they install the app, with
// ?installation_id=. That ID can be forged, so nothing is recorded here: the
// route signs it with the signed-in user and their owner, and sends them
// through GitHub's OAuth page to /a/github/callback, which checks it. How the
// whole connection works is in lib/github/connect.ts.
//
// Under /a, so the proxy sends a signed-out visitor to sign-in and back here
// with the query intact.
//
// setup_action=request: an organisation member asked an admin to install the
// app. There's no installation yet, so there's nothing to check.

import { type NextRequest, NextResponse } from "next/server";
import { githubAuthorizeUrl, returnFromGithub, signConnectState } from "@/lib/github/connect";
import { resolveActor } from "@/lib/supabase/actor";

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;

  if (params.get("setup_action") === "request") return returnFromGithub(request, "requested");

  const installationId = Number(params.get("installation_id"));
  if (!Number.isSafeInteger(installationId) || installationId <= 0) {
    return returnFromGithub(request, "invalid");
  }

  const result = await resolveActor();
  if (!result.ok) return returnFromGithub(request, "failed");

  // The return cookie stays: the callback reads it at the end of the trip.
  const state = signConnectState({
    userId: result.actor.userId,
    ownerId: result.actor.ownerId,
    installationId,
  });
  return NextResponse.redirect(githubAuthorizeUrl(state));
}
