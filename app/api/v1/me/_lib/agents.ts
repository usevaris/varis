// app/api/v1/me/_lib/agents.ts
//
// GET /v1/me/agents
//
// The caller's live agents in the owner they picked (X-Varis-Owner-Identifier),
// for the CLI's agent picker in `varis skills add` and `varis skills update`.
// Only the agents this member created: install_skill refuses anyone else's
// (spec, "CLI"), so the picker never offers one that would fail.
//
// Each agent carries the skills folder of the app it runs in, from its OAuth
// client's registered name, so the CLI can suggest where its files go.

import { apiAuthError, apiError, apiSuccess, newRequestId } from "@/lib/api/response";
import { reportError } from "@/lib/error-reporting";
import { skillsFolderFor } from "@/lib/skills/delivery/client-folders";
import { adminClient } from "@/lib/supabase/admin";
import { requireDeveloperWithMembership } from "@/lib/supabase/gateway-actor";

type AgentRow = {
  id: string;
  name: string;
  client_name: string | null;
  created_at: string;
};

export async function GET(request: Request) {
  const requestId = newRequestId();

  const auth = await requireDeveloperWithMembership(request.headers, []);
  if (!auth.ok) return apiAuthError(auth, requestId);
  const { ownerId, userId } = auth.actor;

  const { data, error } = await adminClient()
    .from("agents")
    .select("id, name, client_name, created_at")
    .eq("owner_id", ownerId)
    .eq("created_by_user_id", userId)
    .is("revoked_at", null)
    .order("created_at", { ascending: true })
    .overrideTypes<AgentRow[], { merge: false }>();

  if (error) {
    console.error("[api] agents lookup failed", { requestId, error });
    reportError(error, { where: "api.agents_lookup", requestId, ownerId });
    return apiError(500, "internal_error", "Could not list your agents.", requestId);
  }

  const agents = (data ?? []).map((a) => ({
    id: a.id,
    name: a.name,
    client_name: a.client_name,
    skills_folder: skillsFolderFor(a.client_name),
    created_at: a.created_at,
  }));
  return apiSuccess({ agents }, requestId);
}
