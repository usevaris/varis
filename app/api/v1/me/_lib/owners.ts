// app/api/v1/me/_lib/owners.ts
//
// GET /v1/me/owners
//
// The owners the signed-in developer belongs to, for `varis init` to offer as
// a picker before it writes the chosen owner_id into varis.json.
//
// Needs a device token and nothing else: the caller has not picked an owner
// yet, which is the point of the call. The MVP gives each user one owner, so
// the list has one entry; the picker is built for the schema, which allows
// many.

import { adminClient } from "@/lib/supabase/admin";
import { reportError } from "@/lib/error-reporting";
import { apiError, apiSuccess, newRequestId } from "@/lib/api/response";
import { requireStandaloneDeveloper } from "@/lib/supabase/gateway-actor";

type MembershipRow = {
  role: string;
  owners: { id: string; name: string };
};

export async function GET(request: Request) {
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

  const { data, error } = await adminClient()
    .from("members")
    .select("role, owners!inner(id, name)")
    .eq("user_id", auth.developer.userId)
    .returns<MembershipRow[]>();

  if (error) {
    console.error("[api] owners lookup failed", { requestId, error });
    reportError(error, { where: "api.owners_lookup", requestId });
    return apiError(
      500,
      "internal_error",
      "Could not list your owners.",
      requestId,
    );
  }

  const owners = (data ?? [])
    .map((m) => ({ id: m.owners.id, name: m.owners.name, role: m.role }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return apiSuccess({ owners }, requestId);
}
