"use server";

import { revalidatePath } from "next/cache";
import { reportError } from "@/lib/error-reporting";
import { resolveActor } from "@/lib/supabase/actor";
import { serverClient } from "@/lib/supabase/server";
import { type HandleState, handleState } from "@/lib/workspace/handle";

// The workspace handle, for the setup screen on /a/skills and /a/services.
// The actor comes from the session, never the browser.

export async function handleStateAction(): Promise<HandleState> {
  const resolved = await resolveActor();
  if (!resolved.ok) throw new Error(resolved.error);
  return handleState(resolved.actor);
}

/** Mirrors owners_slug_format: GitHub's rules for a username. */
const SLUG = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/;

/**
 * Sets the workspace handle, through the user's own session so the owners
 * update policy checks membership. The database refuses a reserved, taken,
 * or locked handle; each refusal gets its own message.
 */
export async function setOwnerSlugAction(
  input: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const resolved = await resolveActor();
  if (!resolved.ok) return { ok: false, error: resolved.error };

  const slug = input.trim().toLowerCase();
  if (slug.length > 39 || !SLUG.test(slug)) {
    return {
      ok: false,
      error:
        "Use up to 39 lowercase letters, numbers, and hyphens. Start and end with a letter or number.",
    };
  }

  const supabase = await serverClient();
  const { error } = await supabase.from("owners").update({ slug }).eq(
    "id",
    resolved.actor.ownerId,
  );
  if (error) {
    if (error.code === "23505") {
      return { ok: false, error: `${slug} is taken. Try another.` };
    }
    if (error.message === "owner_slug_reserved") {
      return { ok: false, error: `${slug} is reserved by Varis. Try another.` };
    }
    if (error.message === "owner_slug_locked") {
      return {
        ok: false,
        error:
          "Your handle can't change once you've published a skill or a service.",
      };
    }
    reportError(error, {
      where: "workspace.set_owner_slug",
      ownerId: resolved.actor.ownerId,
    });
    return { ok: false, error: "Couldn't save your handle. Try again." };
  }

  revalidatePath("/a/skills");
  revalidatePath("/a/services");
  return { ok: true };
}
