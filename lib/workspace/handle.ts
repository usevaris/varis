import "server-only";
import { adminClient } from "@/lib/supabase/admin";

// The workspace handle (owners.slug): the first half of every name Varis
// publishes under, `handle/name` for skills now and for services later. Both
// /a/skills and /a/services ask for it before anything else.
//
// Read on service_role, because the GitHub username lives on the user's
// identity (auth.identities), which no browser query can read.

type Actor = { userId: string; ownerId: string };

export type HandleState = {
  /** The workspace's handle, or null until a member picks one. */
  slug: string | null;
  /** A free handle to prefill, from suggest_owner_slug. Null once set. */
  suggestedSlug: string | null;
  /**
   * The user's GitHub username, lowercased as a handle must be, when they
   * linked GitHub. Null otherwise.
   */
  githubUsername: string | null;
};

export async function handleState(actor: Actor): Promise<HandleState> {
  const db = adminClient();
  const [owner, user] = await Promise.all([
    db.from("owners").select("slug").eq("id", actor.ownerId).single()
      .overrideTypes<{ slug: string | null }, { merge: false }>(),
    db.auth.admin.getUserById(actor.userId),
  ]);
  if (owner.error) throw new Error(`owners read failed: ${owner.error.code}`);
  if (user.error) {
    throw new Error(`auth user read failed: ${user.error.message}`);
  }

  let suggestedSlug: string | null = null;
  if (!owner.data.slug) {
    const { data, error } = await db.rpc("suggest_owner_slug", {
      arg_user_id: actor.userId,
    });
    if (error) throw new Error(`suggest_owner_slug failed: ${error.code}`);
    suggestedSlug = (data as string | null) ?? null;
  }

  return {
    slug: owner.data.slug,
    suggestedSlug,
    githubUsername: githubUsername(user.data.user?.identities),
  };
}

/** Supabase keeps GitHub's login as user_name on the identity. */
function githubUsername(
  identities:
    | { provider: string; identity_data?: Record<string, unknown> }[]
    | undefined,
) {
  const data = identities?.find((i) => i.provider === "github")?.identity_data;
  const login = data?.user_name ?? data?.preferred_username;
  return typeof login === "string" && login ? login.toLowerCase() : null;
}
