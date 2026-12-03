// POST /v1/skills/{owner}/{name}/install
//
// A member installs a skill on their agents from the CLI (`varis skills add`
// and `varis skills update`), with a device token and the owner they picked
// (X-Varis-Owner-Identifier). Body:
//
//   agent_ids                 the agents, each one the member created in the
//                             owner and still live
//   accept_qualifying_update  accepts a paid update, when the owner lets the
//                             asker decide; as get_skill's flag
//
// One route for both commands, so the CLI never buys a skill twice:
//
//   1. Check every agent is the member's, live, in this owner.
//   2. Agents without the skill install it together (install_skill): all
//      charged, or none, with a shortfall for the whole set.
//   3. Agents with it, or with a skill it replaced, move to the latest
//      version one by one (deliverSkillUpdate), each charged by tier as the
//      owner's consent allows, with notices. These aren't check-ins: a
//      person running the CLI isn't a sign the agent used the skill.
//   4. Every agent gets a download link for its own copy, since each copy
//      carries that agent's fingerprint in VARIS.md.
//
// The owner and the member come from the credential, never the body.

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  apiAuthError,
  apiError,
  apiSuccess,
  newRequestId,
} from "@/lib/api/response";
import { reportError } from "@/lib/error-reporting";
import { creditsToUsdDecimal } from "@/lib/money";
import { createFundingLink } from "@/lib/payments/funding-link";
import { skillsFolderFor } from "@/lib/skills/delivery/client-folders";
import { adminClient } from "@/lib/supabase/admin";
import {
  type DeveloperActor,
  PERMISSIONS,
  requireDeveloperWithMembership,
} from "@/lib/supabase/gateway-actor";
import {
  callInstall,
  deliverSkillUpdate,
  type DeliveryOutcome,
  describeVersion,
  failure,
  type GetSkillFailure,
  type LinkBundle,
  linkBundle,
  liveInstall,
  notFound,
} from "./get-skill";
import type { SkillHandleParams } from "./lookup";
import { resolveSkillId } from "./resolve";

/** Enough for any one person's agents, and a bound on one request's work. */
export const MAX_AGENTS_PER_INSTALL = 50;

const AGENT_ID = /^var_agnt_[0-9A-Za-z]{14}$/;

type AgentRow = { id: string; client_name: string | null };

export type AgentInstallResult = {
  agent_id: string;
  status: DeliveryOutcome["status"];
  version: number;
  fingerprint: string;
  charged_usd: string;
  notices: string[];
  funding_url?: string;
  /** A paid update waits for accept_qualifying_update: the CLI asks. */
  awaiting_acceptance?: true;
  bundle: LinkBundle;
};

export async function POST(request: Request, context: SkillHandleParams) {
  const requestId = newRequestId();

  const auth = await requireDeveloperWithMembership(request.headers, [
    PERMISSIONS.skillsInstall,
  ]);
  if (!auth.ok) return apiAuthError(auth, requestId);

  const body = await readBody(request);
  if (typeof body === "string") {
    return apiError(400, "invalid_request", body, requestId);
  }

  const { owner, name } = await context.params;
  try {
    const result = await installOnAgents(
      adminClient(),
      auth.actor,
      `${owner}/${name}`,
      body,
    );
    return result.ok ? apiSuccess(result.body, requestId) : Response.json(
      { error: result.error, request_id: requestId },
      { status: result.status, headers: { "X-Varis-Request-Id": requestId } },
    );
  } catch (error) {
    console.error("[api] skill install failed", { requestId, error });
    reportError(error, {
      where: "api.skill_install",
      requestId,
      ownerId: auth.actor.ownerId,
    });
    return apiError(
      500,
      "internal_error",
      "Could not install the skill.",
      requestId,
    );
  }
}

type InstallBody = {
  agentIds: string[];
  acceptQualifyingUpdate: boolean | null;
};

/** The body, or what's wrong with it. */
async function readBody(request: Request): Promise<InstallBody | string> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return "The body is not valid JSON.";
  }
  const { agent_ids: agentIds, accept_qualifying_update: accept } =
    (raw ?? {}) as Record<string, unknown>;
  if (
    !Array.isArray(agentIds) || agentIds.length === 0 ||
    agentIds.length > MAX_AGENTS_PER_INSTALL ||
    !agentIds.every((id) => typeof id === "string" && AGENT_ID.test(id))
  ) {
    return `agent_ids must list between 1 and ${MAX_AGENTS_PER_INSTALL} agent IDs (var_agnt_).`;
  }
  if (accept !== undefined && accept !== null && typeof accept !== "boolean") {
    return "accept_qualifying_update must be true or false.";
  }
  return {
    agentIds: [...new Set(agentIds as string[])].sort(),
    acceptQualifyingUpdate: accept ?? null,
  };
}

export async function installOnAgents(
  db: SupabaseClient,
  actor: DeveloperActor,
  handle: string,
  body: InstallBody,
): Promise<
  | {
    ok: true;
    body: {
      skill: { id: string; handle: string; name: string };
      charged_usd: string;
      agents: AgentInstallResult[];
    };
  }
  | GetSkillFailure
> {
  const skillId = await resolveSkillId(db, handle);
  if (!skillId) return notFound("No skill has that handle.");

  // 1. Every agent the member's own, live, in this owner.
  const agents = await membersAgents(db, actor, body.agentIds);
  const stranger = body.agentIds.find((id) => !agents.has(id));
  if (stranger) {
    return failure(
      403,
      "forbidden",
      `${stranger} isn't one of your live agents in this workspace.`,
    );
  }

  // Which agents already have the skill, or a skill it replaced.
  const existing = new Map<string, string>();
  for (const agentId of body.agentIds) {
    const fingerprint = await liveInstall(db, agentId, skillId);
    if (fingerprint) existing.set(agentId, fingerprint);
  }

  // 2. New installs, all or none.
  const outcomes = new Map<string, DeliveryOutcome>();
  const newAgents = body.agentIds.filter((id) => !existing.has(id));
  if (newAgents.length > 0) {
    const attempt = await callInstall(db, {
      ownerId: actor.ownerId,
      skillId,
      agentIds: newAgents,
      userId: actor.userId,
    });
    if ("problem" in attempt) return installRefusal(attempt, actor.ownerId);
    for (const row of attempt.rows) {
      outcomes.set(row.agent_id, {
        status: "installed",
        fingerprint: row.fingerprint,
        versionId: row.skill_version_id,
        chargedCredits: row.charged_credits,
        notices: [],
        sendBundle: true,
      });
    }
  }

  // 3. Updates, one agent at a time.
  for (const [agentId, fingerprint] of existing) {
    const outcome = await deliverSkillUpdate(db, {
      agentId,
      ownerId: actor.ownerId,
      fingerprint,
      acceptQualifyingUpdate: body.acceptQualifyingUpdate,
    });
    if ("ok" in outcome) return outcome;
    outcomes.set(agentId, outcome);
  }

  // 4. Each agent's own copy.
  const results: AgentInstallResult[] = [];
  let skill: { id: string; handle: string; name: string } | null = null;
  let chargedCredits = 0;
  for (const agentId of body.agentIds) {
    const outcome = outcomes.get(agentId)!;
    const version = await describeVersion(db, outcome.versionId);
    skill ??= { id: version.id, handle: version.handle, name: version.name };
    const bundle = await linkBundle(
      outcome.versionId,
      outcome.fingerprint,
      skillsFolderFor(agents.get(agentId)!.client_name),
    );
    chargedCredits += outcome.chargedCredits;
    results.push({
      agent_id: agentId,
      status: outcome.status,
      version: version.version,
      fingerprint: outcome.fingerprint,
      charged_usd: creditsToUsdDecimal(outcome.chargedCredits),
      notices: outcome.notices,
      ...(outcome.fundingUrl ? { funding_url: outcome.fundingUrl } : {}),
      ...(outcome.awaitingAcceptance
        ? { awaiting_acceptance: true as const }
        : {}),
      bundle,
    });
  }

  return {
    ok: true,
    body: {
      skill: skill!,
      charged_usd: creditsToUsdDecimal(chargedCredits),
      agents: results,
    },
  };
}

/** The requested agents that are the member's own, live, in the owner. */
async function membersAgents(
  db: SupabaseClient,
  actor: DeveloperActor,
  agentIds: string[],
): Promise<Map<string, AgentRow>> {
  const { data, error } = await db
    .from("agents")
    .select("id, client_name")
    .in("id", agentIds)
    .eq("owner_id", actor.ownerId)
    .eq("created_by_user_id", actor.userId)
    .is("revoked_at", null)
    .overrideTypes<AgentRow[], { merge: false }>();
  if (error) throw new Error(`agents read failed: ${error.code}`);
  return new Map((data ?? []).map((a) => [a.id, a]));
}

/** install_skill's refusal, worded for a person at the CLI. */
function installRefusal(
  attempt: { problem: string; detail: string | null },
  ownerId: string,
): GetSkillFailure {
  switch (attempt.problem) {
    case "insufficient_funds": {
      const shortfallCredits = Number(attempt.detail) || 0;
      return failure(
        402,
        "insufficient_funds",
        "The balance is too low to install this skill on these agents. Top up at the funding_url, then try again.",
        // As openapi.yaml's InsufficientFundsError: credits, since a
        // shortfall can fall between cents.
        {
          shortfall_credits: shortfallCredits,
          funding_url: createFundingLink({ ownerId, shortfallCredits }),
        },
      );
    }
    case "per_call_limit_exceeded":
      return failure(
        403,
        "forbidden",
        "This install costs more than an agent's per-call spend limit allows.",
      );
    case "daily_limit_exceeded":
      return failure(
        403,
        "forbidden",
        "An agent has reached its daily spend limit.",
      );
    case "agent_not_eligible":
      return failure(
        403,
        "forbidden",
        `${attempt.detail} isn't one of your live agents in this workspace.`,
      );
    case "not_a_member":
      return failure(
        403,
        "forbidden",
        "You aren't a member of this workspace.",
      );
    case "skill_deprecated":
      return notFound(
        attempt.detail
          ? `This skill was replaced. Its successor is ${attempt.detail}.`
          : "This skill is no longer available.",
      );
    case "skill_unavailable":
      return notFound("This skill has no version available yet.");
    default:
      return notFound("No skill has that handle.");
  }
}
