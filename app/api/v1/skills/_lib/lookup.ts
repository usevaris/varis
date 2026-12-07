// GET /v1/skills/{owner}/{name}
// GET /v1/skills/{id}
//
// One skill by its handle or its ID (var_skll_), as find_skill lists it:
// what `varis skills add` shows before it charges anything. Either
// credential works. The answer carries the handle, which the install route
// takes.
//
// For a member (device token), it also names which of their agents in the
// chosen owner already have the skill, so the CLI can total the charge for
// the rest and ask before overwriting files.
//
// The handle is two path segments because it holds a slash; an ID is one,
// served from the same [owner] folder, since Next names a level's dynamic
// segment once. Fingerprints are for agents, through get_skill.

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  apiAuthError,
  apiError,
  apiSuccess,
  newRequestId,
} from "@/lib/api/response";
import { reportError } from "@/lib/error-reporting";
import { adminClient } from "@/lib/supabase/admin";
import {
  type DeveloperActor,
  resolveAgentOrDeveloper,
} from "@/lib/supabase/gateway-actor";
import { findSkillById } from "./find";
import { resolveSkillId, SKILL_ID } from "./resolve";

export type SkillHandleParams = {
  params: Promise<{ owner: string; name: string }>;
};
/** /v1/skills/{id}: the one segment is the ID, in the folder named [owner]. */
export type SkillIdParams = { params: Promise<{ owner: string }> };

export async function GET(
  request: Request,
  context: SkillHandleParams | SkillIdParams,
) {
  const requestId = newRequestId();

  const auth = await resolveAgentOrDeveloper(request.headers);
  if (!auth.ok) return apiAuthError(auth, requestId);

  const params: { owner: string; name?: string } = await context.params;
  // One segment is an ID only: a handle always has two.
  const ref = params.name === undefined
    ? params.owner
    : `${params.owner}/${params.name}`;
  const db = adminClient();

  try {
    const skillId = params.name === undefined && !SKILL_ID.test(ref)
      ? null
      : await resolveSkillId(db, ref);
    const skill = skillId ? await findSkillById(skillId) : null;
    if (!skill) {
      return apiError(
        404,
        "not_found",
        "No listed skill has that handle or ID.",
        requestId,
      );
    }

    const installedOn = auth.actor.kind === "developer"
      ? await agentsWithSkill(db, auth.actor, skill.id)
      : undefined;
    return apiSuccess({
      skill,
      ...(installedOn ? { installed_on: installedOn } : {}),
    }, requestId);
  } catch (error) {
    console.error("[api] skill lookup failed", { requestId, error });
    reportError(error, { where: "api.skill_lookup", requestId });
    return apiError(
      500,
      "internal_error",
      "Could not read the skill.",
      requestId,
    );
  }
}

/** The member's agents in the owner with a live install of the skill. */
async function agentsWithSkill(
  db: SupabaseClient,
  actor: DeveloperActor,
  skillId: string,
): Promise<string[]> {
  // Each install with its agent, read upwards, filtered on the agent.
  const { data, error } = await db
    .from("skill_installs")
    .select("agent_id, agents!inner (owner_id, created_by_user_id, revoked_at)")
    .eq("skill_id", skillId)
    .is("closed_at", null)
    .eq("agents.owner_id", actor.ownerId)
    .eq("agents.created_by_user_id", actor.userId)
    .is("agents.revoked_at", null)
    .overrideTypes<{ agent_id: string }[], { merge: false }>();
  if (error) throw new Error(`skill_installs read failed: ${error.code}`);
  return (data ?? []).map((r) => r.agent_id).sort();
}
