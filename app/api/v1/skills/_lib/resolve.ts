// What an agent can name a skill by: its ID (var_skll_), its owner/name
// handle, or the fingerprint of an install (var_fgpt_). Shared by every
// skill tool, so they all read a reference the same way.

import type { SupabaseClient } from "@supabase/supabase-js";

export const FINGERPRINT = /^var_fgpt_[0-9A-Za-z]{14}$/;
const SKILL_ID = /^var_skll_[0-9A-Za-z]{14}$/;
const HANDLE = /^([a-z0-9](?:[a-z0-9-]*[a-z0-9])?)\/([a-z0-9]+(?:-[a-z0-9]+)*)$/;

/**
 * The skill ID for an ID or a handle: null when nothing matches, undefined
 * when the reference is neither. Fingerprints are each caller's to handle.
 */
export async function resolveSkillId(db: SupabaseClient, ref: string): Promise<string | null | undefined> {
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
    .from("skills").select("id").eq("owner_id", owner.id).eq("name", handle[2]).maybeSingle()
    .overrideTypes<{ id: string }, { merge: false }>();
  if (error) throw new Error(`skills read failed: ${error.code}`);
  return skill?.id ?? null;
}
