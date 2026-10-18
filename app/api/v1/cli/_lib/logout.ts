// app/api/v1/cli/_lib/logout.ts
//
// POST /v1/cli/logout
//
// `varis logout` calls this before deleting the credentials file. It revokes
// the device token that made the request, and only that one: other machines
// signed in as the same developer stay signed in. Signing out every machine
// is the dashboard's job, under account settings, Devices.
//
// Needs the device token and nothing else. After this returns, the token is
// rejected on every route, including this one: a second logout is a 401,
// which the CLI treats the same as success because the machine is signed out
// either way.

import { adminClient } from "@/lib/supabase/admin";
import { reportError } from "@/lib/error-reporting";
import { apiError, apiSuccess, newRequestId } from "@/lib/api/response";
import { requireStandaloneDeveloper } from "@/lib/supabase/gateway-actor";

export async function POST(request: Request) {
  const requestId = newRequestId();

  const auth = await requireStandaloneDeveloper(request.headers);
  if (!auth.ok) {
    const code = auth.status === 403
      ? "forbidden"
      : auth.status === 500
      ? "internal_error"
      : "unauthorized";
    return apiError(auth.status, code, auth.message, requestId);
  }

  const { userId, deviceTokenId } = auth.developer;

  // Matched on the user as well as the id, so this can only ever revoke a
  // token belonging to the person who presented it.
  const { error } = await adminClient()
    .from("device_tokens")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", deviceTokenId)
    .eq("user_id", userId)
    .is("revoked_at", null);

  if (error) {
    console.error("[cli] logout revoke failed", { requestId, error });
    reportError(error, { where: "cli.logout_revoke", requestId });
    return apiError(
      500,
      "internal_error",
      "Could not sign this machine out. Try again.",
      requestId,
    );
  }

  return apiSuccess({ signed_out: true }, requestId);
}
