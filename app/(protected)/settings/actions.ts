"use server";

import { createClient } from "@supabase/supabase-js";
import { adminClient } from "@/lib/supabase/admin";
import { reportError } from "@/lib/error-reporting";
import { serverClient } from "@/lib/supabase/server";
import { MIN_PASSWORD_LENGTH } from "@/lib/auth/password";

// Account settings that act on credentials. Server actions, because each one
// must be scoped to the signed-in user by the server, not by the browser.

export type Device = {
  id: string;
  device_name: string;
  display_prefix: string;
  created_at: string;
  last_used_at: string | null;
  expires_at: string;
};

async function sessionUser() {
  const supabase = await serverClient();
  const { data: { user } } = await supabase.auth.getUser();
  return { supabase, user };
}

/**
 * Machines signed in to the CLI as this user: tokens neither revoked nor
 * expired. device_tokens has no RLS policies, so this reads on service_role
 * and filters by the session's user id itself. Hashes are never selected.
 */
export async function listDevicesAction(): Promise<
  { ok: true; devices: Device[] } | { ok: false; error: string }
> {
  const { user } = await sessionUser();
  if (!user) return { ok: false, error: "You must be signed in." };

  const { data, error } = await adminClient()
    .from("device_tokens")
    .select(
      "id, device_name, display_prefix, created_at, last_used_at, expires_at",
    )
    .eq("user_id", user.id)
    .is("revoked_at", null)
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false });

  if (error) {
    console.error("[settings] list devices failed", { error });
    reportError(error, { where: "settings.list_devices", userId: user.id });
    return { ok: false, error: "Couldn't load your devices." };
  }

  return { ok: true, devices: data as Device[] };
}

/**
 * Signs one machine out of the CLI. Matches on the session's user as well as
 * the id, so a guessed id belonging to someone else revokes nothing. The next
 * request from that machine is rejected and it has to run varis login again.
 */
export async function revokeDeviceAction(
  deviceId: string,
): Promise<{ error?: string }> {
  const { user } = await sessionUser();
  if (!user) return { error: "You must be signed in." };

  const { data, error } = await adminClient()
    .from("device_tokens")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", deviceId)
    .eq("user_id", user.id)
    .is("revoked_at", null)
    .select("id");

  if (error) {
    console.error("[settings] revoke device failed", { error });
    reportError(error, { where: "settings.revoke_device", userId: user.id });
    return { error: "Couldn't sign that device out. Try again." };
  }

  // Nothing matched: already revoked, or not this user's. Either way the
  // device is not signed in as them, which is what they asked for.
  void data;
  return {};
}

/**
 * Changes the password after checking the current one.
 *
 * supabase/config.toml leaves secure_password_change off, so updateUser alone
 * would let anyone at an unlocked, signed-in browser set a new password. The
 * check signs in with a throwaway client that never touches this browser's
 * cookies, then ends that extra session. The change itself goes through the
 * user's own session, so Supabase applies its password rules.
 */
export async function changePasswordAction(
  currentPassword: string,
  newPassword: string,
): Promise<{ error?: string; field?: "current" | "new" }> {
  const { supabase, user } = await sessionUser();
  if (!user?.email) return { error: "You must be signed in." };

  if (newPassword.length < MIN_PASSWORD_LENGTH) {
    return {
      error: `Use at least ${MIN_PASSWORD_LENGTH} characters.`,
      field: "new",
    };
  }
  if (newPassword === currentPassword) {
    return {
      error: "Choose a password different from the current one.",
      field: "new",
    };
  }

  const verifier = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  const { error: verifyError } = await verifier.auth.signInWithPassword({
    email: user.email,
    password: currentPassword,
  });
  if (verifyError) {
    return { error: "That isn't your current password.", field: "current" };
  }
  // Local scope ends only the session the check just created. The default
  // could sign the user out everywhere.
  await verifier.auth.signOut({ scope: "local" });

  const { error } = await supabase.auth.updateUser({ password: newPassword });
  if (error) {
    return { error: error.message, field: "new" };
  }

  return {};
}
