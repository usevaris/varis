// POST /v1/invoke: DEPRECATED. POST /v1/invocations replaces it, with the
// same request and response. Kept running for integrations that already call
// it; every response says so in its headers.

import { VARIS_API_BASE_URL } from "@/lib/constants";
import { POST as createInvocation } from "@/app/api/v1/invocations/_lib/create";

/** When /v1/invoke was deprecated, 2026-11-01, as RFC 9745 writes a date. */
const DEPRECATED_AT = "@1793491200";

const SUCCESSOR = `<${VARIS_API_BASE_URL}/v1/invocations>; rel="successor-version"`;

export async function POST(request: Request) {
  const response = await createInvocation(request);
  response.headers.set("Deprecation", DEPRECATED_AT);
  response.headers.append("Link", SUCCESSOR);
  return response;
}
