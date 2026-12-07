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

import { after, type NextRequest } from "next/server";
import { reportError } from "@/lib/error-reporting";
import {
  connectGithubInstallation,
  readConnectState,
  returnFromGithub,
} from "@/lib/github/connect";
import { scanInstallationForSkillLinks } from "@/lib/github/connect-scan";
import { resolveActor } from "@/lib/supabase/actor";

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const code = params.get("code");
  const state = params.get("state");

  // The creator cancelled on GitHub's page, which sends ?error= instead.
  if (!code || !state) {
    return returnFromGithub(
      request,
      params.get("error") ? "cancelled" : "invalid",
    );
  }

  const result = await resolveActor();
  if (!result.ok) return returnFromGithub(request, "failed");

  const outcome = await connectGithubInstallation({
    actor: result.actor,
    code,
    state,
  });

  // Connected: after the creator is back, look for repository skills that
  // match their dashboard skills, so /a/skills asks before the first push
  // does (lib/github/connect-scan.ts). The state was just checked, so it
  // names the installation.
  const read = readConnectState(state);
  if (
    (outcome === "connected" || outcome === "already_connected") &&
    read.status === "valid"
  ) {
    const actor = result.actor;
    after(() =>
      scanInstallationForSkillLinks({
        ...actor,
        installationId: read.state.installationId,
      }).catch((error) => {
        console.error("[github-connect] scan failed", {
          message: String(error),
        });
        reportError(error, {
          where: "github.connect_scan",
          ownerId: actor.ownerId,
          userId: actor.userId,
        });
      })
    );
  }
  return returnFromGithub(request, outcome);
}
