// What an agent can name a skill by: its ID (var_skll_), its owner/name
// handle, or the fingerprint of an install (var_fgpt_). Shared by every
// skill tool, so they all read a reference the same way.

import type { SupabaseClient } from "@supabase/supabase-js";

export const FINGERPRINT = /^var_fgpt_[0-9A-Za-z]{14}$/;
export const SKILL_ID = /^var_skll_[0-9A-Za-z]{14}$/;
const HANDLE =
  /^([a-z0-9](?:[a-z0-9-]*[a-z0-9])?)\/([a-z0-9]+(?:-[a-z0-9]+)*)$/;

/**
 * The skill ID for an ID or a handle: null when nothing matches, undefined
 * when the reference is neither. A fingerprint goes to
 * resolveSkillIdFromFingerprint instead.
 */
export async function resolveSkillId(
  db: SupabaseClient,
  ref: string,
): Promise<string | null | undefined> {
  if (SKILL_ID.test(ref)) return ref;
  const handle = HANDLE.exec(ref);
  if (!handle) return undefined;

  // The owner by slug, then the skill by owner and name.
  const { data: owner, error: ownerError } = await db
    .from("owners").select("id").eq("slug", handle[1]).maybeSingle()
    .overrideTypes<{ id: string }, { merge: false }>();
  if (ownerError) throw new Error(`owners read failed: ${ownerError.code}`);
  if (!owner) return null;

  const { data: skill, error } = await db
    .from("skills").select("id").eq("owner_id", owner.id).eq("name", handle[2])
    .maybeSingle()
    .overrideTypes<{ id: string }, { merge: false }>();
  if (error) throw new Error(`skills read failed: ${error.code}`);
  return skill?.id ?? null;
}

export type FingerprintInstall = {
  skillId: string;
  /** The agent the install belongs to. Callers check it against the asker. */
  agentId: string;
  /** The version the install has now: its newest delivery. */
  skillVersionId: string;
};

/**
 * The skill an install's fingerprint names, with the install's agent and
 * current version, or null when no install has that fingerprint.
 */
export async function resolveSkillIdFromFingerprint(
  db: SupabaseClient,
  fingerprint: string,
): Promise<FingerprintInstall | null> {
  // The newest delivery, with its install read upwards in the same query.
  const { data, error } = await db
    .from("skill_version_installs")
    .select("skill_version_id, skill_installs (agent_id, skill_id)")
    .eq("fingerprint", fingerprint)
    .order("delivered_at", { ascending: false })
    .limit(1)
    .overrideTypes<
      {
        skill_version_id: string;
        skill_installs: { agent_id: string; skill_id: string };
      }[],
      { merge: false }
    >();
  if (error) {
    throw new Error(`skill_version_installs read failed: ${error.code}`);
  }
  const delivery = data?.[0];
  if (!delivery) return null;
  return {
    skillId: delivery.skill_installs.skill_id,
    agentId: delivery.skill_installs.agent_id,
    skillVersionId: delivery.skill_version_id,
  };
}
