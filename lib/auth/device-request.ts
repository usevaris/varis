import "server-only";
import { adminClient } from "@/lib/supabase/admin";

// The approval page's view of a device authorisation, and the one write it
// makes. Runs on service_role: device_authorisations has no RLS policies, so
// that the browser can never choose whose approval it records. The user id
// passed to decideDeviceRequest comes from the server-side session.

export type DeviceRequest =
  | { state: "not_found" }
  | { state: "expired" }
  | { state: "approved" }
  | { state: "denied" }
  | {
    state: "pending";
    /** Normalised, no dash. */
    userCode: string;
    deviceName: string;
    createdAt: string;
    expiresAt: string;
  };

type Row = {
  status: "pending" | "approved" | "denied" | "consumed";
  device_name: string;
  created_at: string;
  expires_at: string;
};

/**
 * The most recent handshake with this code. A code is unique among pending
 * handshakes only, so older decided ones can share it; the newest is the one
 * the developer's terminal is showing.
 */
export async function findDeviceRequest(
  userCode: string,
): Promise<DeviceRequest> {
  const { data, error } = await adminClient()
    .from("device_authorisations")
    .select("status, device_name, created_at, expires_at")
    .eq("user_code", userCode)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle<Row>();

  if (error) throw error;
  if (!data) return { state: "not_found" };

  // Consumed means approved and collected. To the person on this page, both
  // are "already approved".
  if (data.status === "approved" || data.status === "consumed") {
    return { state: "approved" };
  }
  if (data.status === "denied") return { state: "denied" };

  if (new Date(data.expires_at).getTime() <= Date.now()) {
    return { state: "expired" };
  }

  return {
    state: "pending",
    userCode,
    deviceName: data.device_name,
    createdAt: data.created_at,
    expiresAt: data.expires_at,
  };
}

/**
 * Approves or denies the pending handshake with this code, as `userId`.
 *
 * The update matches only a pending, unexpired row, so a double click, a
 * second tab, or a code that expired while the page was open changes nothing.
 * The guard trigger enforces the same rules in the database. When nothing
 * matches, the current state is looked up and returned instead, so the page
 * can say why.
 */
export async function decideDeviceRequest(
  userCode: string,
  userId: string,
  decision: "approved" | "denied",
): Promise<DeviceRequest> {
  const now = new Date().toISOString();

  const { data, error } = await adminClient()
    .from("device_authorisations")
    .update({ status: decision, user_id: userId, decided_at: now })
    .eq("user_code", userCode)
    .eq("status", "pending")
    .gt("expires_at", now)
    .select("id");

  if (error) {
    // The guard trigger raises 23514 when the row expired between the filter
    // and the write.
    if (error.code === "23514") return { state: "expired" };
    throw error;
  }

  if (data && data.length > 0) return { state: decision };

  return findDeviceRequest(userCode);
}
