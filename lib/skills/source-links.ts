import "server-only";
import { processGithubDelivery } from "@/lib/github/deliveries";
import { adminClient } from "@/lib/supabase/admin";

// The owner's side of a skill's source (L3, L4), for the /a/skills actions
// in Phase 13. The actor comes from the session (resolveActor), never the
// request; the database checks their membership.
//
//   approveSkillLink            a repository asked to take over a skill
//                               published from the dashboard. Approving
//                               links them and publishes the repository's
//                               latest push straight away, as the skill's
//                               next version.
//   declineSkillLink            the skill stays on the dashboard.
//   disconnectSkillRepository   hands a repository's skill to the
//                               dashboard, so it can be uploaded.

type Actor = { userId: string };

export type SourceLinkResult = { ok: true } | { ok: false; reason: "not_found" | "already_linked" | "forbidden" };

export async function approveSkillLink(actor: Actor, requestId: number): Promise<SourceLinkResult> {
  const { data, error } = await adminClient().rpc("approve_skill_link", {
    arg_request_id: requestId,
    arg_user_id: actor.userId,
  });
  if (error) return refusal(error, "approve_skill_link");

  // The push that asked, reopened. Processed now, so the creator sees the
  // version without pushing again; a failure here is retried by the job.
  const deliveryId = data as string | null;
  if (deliveryId) await processGithubDelivery(deliveryId);
  return { ok: true };
}

export async function declineSkillLink(actor: Actor, requestId: number): Promise<SourceLinkResult> {
  const { data, error } = await adminClient().rpc("decline_skill_link", {
    arg_request_id: requestId,
    arg_user_id: actor.userId,
  });
  if (error) return refusal(error, "decline_skill_link");
  return data ? { ok: true } : { ok: false, reason: "not_found" };
}

export async function disconnectSkillRepository(actor: Actor, skillId: string): Promise<SourceLinkResult> {
  const { data, error } = await adminClient().rpc("disconnect_skill_repository", {
    arg_skill_id: skillId,
    arg_user_id: actor.userId,
  });
  if (error) return refusal(error, "disconnect_skill_repository");
  return data ? { ok: true } : { ok: false, reason: "not_found" };
}

function refusal(error: { code: string; message: string }, rpc: string): SourceLinkResult {
  if (error.code === "42501") return { ok: false, reason: "forbidden" };
  if (error.code === "P0002") return { ok: false, reason: "not_found" };
  if (error.message === "skill_already_linked") return { ok: false, reason: "already_linked" };
  throw new Error(`${rpc} failed: ${error.code}`);
}
