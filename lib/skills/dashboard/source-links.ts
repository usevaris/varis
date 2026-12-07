import "server-only";
import { processGithubDelivery } from "@/lib/github/deliveries";
import { adminClient } from "@/lib/supabase/admin";

// The owner's side of a skill's source (L3, L4), for the /a/skills actions
// in Phase 13. The actor comes from the session (resolveActor), never the
// request; the database checks their membership.
//
//   approveSkillLinks           repositories asked to take over skills
//                               published from the dashboard. Approving
//                               links them and publishes each repository's
//                               latest push straight away, as the skills'
//                               next versions.
//   declineSkillLinks           the skills stay on the dashboard.
//   disconnectSkillRepository   hands a repository's skill to the
//                               dashboard, so it can be uploaded.

type Actor = { userId: string };

export type SourceLinkResult = { ok: true } | {
  ok: false;
  reason: "not_found" | "already_linked" | "forbidden";
};

/**
 * Approves each request, one, or every one a notice lists (Approve all).
 * The database reopens each repository's latest push once, however many of
 * its requests are approved, so each is processed here once, after all the
 * links are in. A refusal doesn't stop the rest; the first is returned.
 */
export async function approveSkillLinks(
  actor: Actor,
  requestIds: number[],
): Promise<SourceLinkResult> {
  const deliveries = new Set<string>();
  let first: SourceLinkResult = { ok: true };
  for (const requestId of requestIds) {
    const { data, error } = await adminClient().rpc("approve_skill_link", {
      arg_request_id: requestId,
      arg_user_id: actor.userId,
    });
    if (error) {
      if (first.ok) first = refusal(error, "approve_skill_link");
      continue;
    }
    if (data) deliveries.add(data as string);
  }

  // The pushes that asked, reopened. Processed now, so the creator sees the
  // versions without pushing again; a failure here is retried by the job.
  for (const deliveryId of deliveries) await processGithubDelivery(deliveryId);
  return first;
}

/** Declines each request. A refusal doesn't stop the rest; the first is returned. */
export async function declineSkillLinks(
  actor: Actor,
  requestIds: number[],
): Promise<SourceLinkResult> {
  let first: SourceLinkResult = { ok: true };
  for (const requestId of requestIds) {
    const { data, error } = await adminClient().rpc("decline_skill_link", {
      arg_request_id: requestId,
      arg_user_id: actor.userId,
    });
    const result: SourceLinkResult = error
      ? refusal(error, "decline_skill_link")
      : data
      ? { ok: true }
      : { ok: false, reason: "not_found" };
    if (first.ok && !result.ok) first = result;
  }
  return first;
}

export async function disconnectSkillRepository(
  actor: Actor,
  skillId: string,
): Promise<SourceLinkResult> {
  const { data, error } = await adminClient().rpc(
    "disconnect_skill_repository",
    {
      arg_skill_id: skillId,
      arg_user_id: actor.userId,
    },
  );
  if (error) return refusal(error, "disconnect_skill_repository");
  return data ? { ok: true } : { ok: false, reason: "not_found" };
}

function refusal(
  error: { code: string; message: string },
  rpc: string,
): SourceLinkResult {
  if (error.code === "42501") return { ok: false, reason: "forbidden" };
  if (error.code === "P0002") return { ok: false, reason: "not_found" };
  if (error.message === "skill_already_linked") {
    return { ok: false, reason: "already_linked" };
  }
  throw new Error(`${rpc} failed: ${error.code}`);
}
