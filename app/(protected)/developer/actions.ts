"use server";

import { resolveActor } from "@/lib/supabase/actor";
import { adminClient } from "@/lib/supabase/admin";
import { revalidatePath } from "next/cache";

export type CreateDeveloperKeyResult =
  | {
    ok: true;
    keyId: string;
    /** Returned here and stored nowhere. The dialog shows it once. */
    secret: string;
    displayPrefix: string;
  }
  | { ok: false; error: string };

export async function createDeveloperKeyAction(input: {
  name: string;
}): Promise<CreateDeveloperKeyResult> {
  const resolved = await resolveActor();
  if (!resolved.ok) {
    return { ok: false, error: resolved.error };
  }

  const name = input.name.trim();
  if (!name) {
    return { ok: false, error: "Give the key a name." };
  }

  const admin = adminClient();
  const { data, error } = await admin
    .rpc("create_developer_key", {
      arg_owner_id: resolved.actor.ownerId,
      arg_name: name,
      arg_created_by_user_id: resolved.actor.userId,
    })
    .single<{ key_id: string; secret: string; display_prefix: string }>();

  if (error || !data) {
    console.error("create_developer_key failed", error);

    // 54000 is the 10-key cap.
    if (error?.code === "54000") {
      return {
        ok: false,
        error: "You already have 10 active keys. Revoke one to create another.",
      };
    }

    return { ok: false, error: "Could not create the key. Try again." };
  }

  revalidatePath("/developer");

  return {
    ok: true,
    keyId: data.key_id,
    secret: data.secret,
    displayPrefix: data.display_prefix,
  };
}

export type RevokeDeveloperKeyResult =
  | { ok: true }
  | { ok: false; error: string };

export async function revokeDeveloperKeyAction(input: {
  keyId: string;
}): Promise<RevokeDeveloperKeyResult> {
  const resolved = await resolveActor();
  if (!resolved.ok) {
    return { ok: false, error: resolved.error };
  }

  const admin = adminClient();

  // The user id is passed so revoked_by_user_id fills. The function checks
  // membership against it, so a forged key id from another owner raises 42501.
  const { error } = await admin.rpc("revoke_developer_key", {
    arg_key_id: input.keyId,
    arg_user_id: resolved.actor.userId,
  });

  if (error) {
    console.error("revoke_developer_key failed", error);
    return { ok: false, error: "Could not revoke the key. Try again." };
  }

  revalidatePath("/developer");

  return { ok: true };
}
