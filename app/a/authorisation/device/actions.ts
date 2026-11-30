"use server";

import { serverClient } from "@/lib/supabase/server";
import { reportError } from "@/lib/error-reporting";
import { normaliseUserCode } from "@/lib/auth/user-code";
import {
  decideDeviceRequest,
  type DeviceRequest,
} from "@/lib/auth/device-request";

export type DecideResult =
  | DeviceRequest
  | { state: "signed_out" }
  | { state: "error" };

/**
 * Approve or deny a CLI sign-in. The user is read from the session on the
 * server, never from the form, because the approval issues that user's token
 * to whichever machine holds the device code.
 */
export async function decideDeviceAction(
  code: string,
  decision: "approved" | "denied",
): Promise<DecideResult> {
  const userCode = normaliseUserCode(code);
  if (!userCode) return { state: "not_found" };

  const supabase = await serverClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { state: "signed_out" };

  try {
    return await decideDeviceRequest(userCode, user.id, decision);
  } catch (error) {
    console.error("[device] decide failed", { error });
    reportError(error, { where: "cli.decide_device_request", userId: user.id });
    return { state: "error" };
  }
}
