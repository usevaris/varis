// GET /v1/skills/bundles/{token}
//
// Serves the bundle a download link names (lib/skills/delivery/bundle-link.ts). The
// signed token is the only credential, so an agent's `curl | tar` needs no
// header. The archive is rebuilt on each request and comes out byte for
// byte the same, so it matches the SHA-256 get_skill gave with the link.
//
//   200  the .tar.gz
//   404  a token that isn't genuine, or a version that's gone
//   410  a genuine link past its 10 minutes: call get_skill again
//   429  too many downloads from one address

import { apiError, newRequestId } from "@/lib/api/response";
import { hitRateLimit, ipSubject, rateLimitedResponse } from "@/lib/rate-limit";
import { readBundleLink } from "@/lib/skills/delivery/bundle-link";
import { deliveredArchive } from "@/lib/skills/delivery/deliver";

export async function GET(
  request: Request,
  context: { params: Promise<{ token: string }> },
) {
  const requestId = newRequestId();

  const limit = await hitRateLimit("skillBundle", ipSubject(request.headers));
  if (!limit.allowed) {
    return rateLimitedResponse(requestId, limit.retryAfterSeconds);
  }

  // params is a promise in Next 15 and later.
  const { token } = await context.params;
  const link = readBundleLink(token);
  if (link.status === "invalid") {
    return apiError(
      404,
      "not_found",
      "This download link isn't valid.",
      requestId,
    );
  }
  if (link.status === "expired") {
    return apiError(
      410,
      "not_found",
      "This download link has expired. Call get_skill again for a new one, it's free.",
      requestId,
    );
  }

  const archive = await deliveredArchive(link.link);
  if (!archive) {
    return apiError(
      404,
      "not_found",
      "This skill version no longer exists.",
      requestId,
    );
  }

  return new Response(new Uint8Array(archive.bytes), {
    headers: {
      "Content-Type": "application/gzip",
      "Content-Disposition":
        `attachment; filename="${archive.skillName}.tar.gz"`,
      "Cache-Control": "private, no-store",
      "X-Content-SHA256": archive.sha256,
      "X-Varis-Request-Id": requestId,
    },
  });
}
