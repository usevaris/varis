import "server-only";
import { serverClient } from "./server";

export type Actor = {
  userId: string;
  ownerId: string;
};

export type ActorResult =
  | { ok: true; actor: Actor }
  | { ok: false; error: string };

/**
 * Resolves the signed-in user and the owner they belong to.
 *
 * Every server action that calls a security definer function needs both: the
 * function takes owner_id and the acting user id explicitly, because
 * service_role carries no session and auth.uid() is null inside it.
 *
 * The members select runs through RLS with the user's own session, and is
 * filtered to the user, so it can only return an owner the user belongs to. That is what makes it safe to
 * pass the result to a function running with elevated rights.
 */
export async function resolveActor(): Promise<ActorResult> {
  const supabase = await serverClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Not signed in." };
  }

  // One user to one owner in the MVP. Read from members, never owners: the
  // owners policy also shows every owner with a published service, so an
  // unfiltered owners select can return someone else's.
  const { data: membership, error } = await supabase
    .from("members")
    .select("owner_id")
    .eq("user_id", user.id)
    .order("created_at")
    .limit(1)
    .single<{ owner_id: string }>();

  if (error || !membership) {
    return { ok: false, error: "No workspace found for this account." };
  }

  return { ok: true, actor: { userId: user.id, ownerId: membership.owner_id } };
}
