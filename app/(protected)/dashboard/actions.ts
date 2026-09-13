"use server";

import { adminClient } from "@/lib/supabase/admin";
import { serverClient } from "@/lib/supabase/server";

export async function deleteAccountAction(): Promise<{ error?: string }> {
  const supabase = await serverClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { error: "You must be signed in." };
  }

  // Deleting through the admin API cascades: auth.users -> public.users ->
  // public.members. The owner row is left behind (a user can create more than
  // one over time, and cleanup there is a separate, unrelated concern).
  const { error } = await adminClient().auth.admin.deleteUser(user.id);

  if (error) {
    return { error: "Couldn't delete your account. Try again." };
  }

  await supabase.auth.signOut();

  return {};
}
