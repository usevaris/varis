// GET /a/github/callback: the publishing app's OAuth callback URL.
//
// GitHub's OAuth page sends the creator here with ?code= and the state the
// setup route signed. connectGithubInstallation checks both against the
// signed-in user and records the connection; the creator lands back on the
// page they started from, with ?github=<outcome>. How the whole connection
// works is in lib/github/connect.ts.
//
// The owner and user come from the session (resolveActor), never from the
// query. The state only says which installation to check, and must name the
// same user and owner.

import type { NextRequest } from "next/server";
import { connectGithubInstallation, returnFromGithub } from "@/lib/github/connect";
import { resolveActor } from "@/lib/supabase/actor";

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const code = params.get("code");
  const state = params.get("state");

  // The creator cancelled on GitHub's page, which sends ?error= instead.
  if (!code || !state) {
    return returnFromGithub(request, params.get("error") ? "cancelled" : "invalid");
  }

  const result = await resolveActor();
  if (!result.ok) return returnFromGithub(request, "failed");

  const outcome = await connectGithubInstallation({ actor: result.actor, code, state });
  return returnFromGithub(request, outcome);
}
