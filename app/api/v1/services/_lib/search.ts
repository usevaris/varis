// GET /v1/services
//
// Ranked, keyset-paginated search over published services. Accepts either
// credential type, because both an agent choosing what to call and a developer
// checking what exists are legitimate readers.

import { adminClient } from "@/lib/supabase/admin";
import { reportError } from "@/lib/error-reporting";
import { apiError, apiSuccess, newRequestId } from "@/lib/api/response";
import { centsToCredits, creditsToUsdDecimal } from "@/lib/money";
import { resolveAgentOrDeveloper } from "@/lib/supabase/gateway-actor";
import { VARIS_API_BASE_URL } from "@/lib/constants";

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

/** A row as search_services returns it. */
type SearchRow = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  instructions: string | null;
  service_type: string;
  /** What one call charges, the buyer fee included. */
  price_credits: number;
  version: string;
  status: string;
  provider_name: string | null;
  categories: string[];
  input_schema: Record<string, unknown>;
  output_schema: Record<string, unknown>;
  created_at: string;
  updated_at: string;
  rank: number;
};

/**
 * The cursor is the last row's rank and id, base64url encoded so it reads as
 * opaque. Encoding is not security: anyone can decode it. It exists so callers
 * treat it as a token to hand back rather than a value to construct, which
 * leaves the pagination scheme free to change.
 */
function encodeCursor(rank: number, id: string): string {
  return Buffer.from(JSON.stringify([rank, id])).toString("base64url");
}

function decodeCursor(cursor: string): { rank: number; id: string } | null {
  try {
    const parsed = JSON.parse(Buffer.from(cursor, "base64url").toString());
    if (
      !Array.isArray(parsed) ||
      typeof parsed[0] !== "number" ||
      typeof parsed[1] !== "string"
    ) {
      return null;
    }
    return { rank: parsed[0], id: parsed[1] };
  } catch {
    return null;
  }
}

export async function GET(request: Request) {
  const requestId = newRequestId();

  // Either credential works, so resolve without asserting a kind.
  const auth = await resolveAgentOrDeveloper(request.headers);
  if (!auth.ok) {
    const code = auth.status === 403
      ? "forbidden"
      : auth.status === 500
      ? "internal_error"
      : "unauthorized";
    return apiError(auth.status, code, auth.message, requestId);
  }

  const params = new URL(request.url).searchParams;

  const q = params.get("q");
  const categories = params.getAll("category").filter((c) => c.length > 0);

  const maxPriceRaw = params.get("max_price_cents");
  let maxPriceCredits: number | null = null;
  if (maxPriceRaw !== null) {
    const cents = Number(maxPriceRaw);
    if (!Number.isInteger(cents) || cents < 0) {
      return apiError(
        400,
        "invalid_request",
        "max_price_cents must be a non-negative integer.",
        requestId,
      );
    }
    maxPriceCredits = centsToCredits(cents);
  }

  const limitRaw = params.get("limit");
  let limit = DEFAULT_LIMIT;
  if (limitRaw !== null) {
    const parsedLimit = Number(limitRaw);
    if (
      !Number.isInteger(parsedLimit) || parsedLimit < 1 ||
      parsedLimit > MAX_LIMIT
    ) {
      return apiError(
        400,
        "invalid_request",
        `limit must be an integer between 1 and ${MAX_LIMIT}.`,
        requestId,
      );
    }
    limit = parsedLimit;
  }

  const cursorRaw = params.get("cursor");
  let cursor: { rank: number; id: string } | null = null;
  if (cursorRaw !== null) {
    cursor = decodeCursor(cursorRaw);
    if (!cursor) {
      return apiError(
        400,
        "invalid_request",
        "The cursor is not valid. Pass back the next_cursor from a previous page.",
        requestId,
      );
    }
  }

  const result = await searchServices({
    query: q,
    categories,
    maxPriceCredits,
    limit,
    cursor,
    requestId,
  });

  if (!result.ok) {
    return apiError(
      500,
      "internal_error",
      "Could not search services.",
      requestId,
    );
  }

  const { services, nextCursor } = result;

  return apiSuccess(
    {
      data: services,
      next_cursor: nextCursor,
      next_url: nextCursor ? buildNextUrl(params, nextCursor) : null,
    },
    requestId,
  );
}

export type PublicService = ReturnType<typeof toPublicService>;

/**
 * One page of published services, ranked for the query. Shared by GET
 * /v1/services, GET /v1/services/{id} for anyone but the owner (with
 * serviceId), and the MCP server's search_services tool. Callers check their
 * own bounds on limit; search_services caps it at 100 regardless.
 *
 * nextCursor is null on the last page.
 */
export async function searchServices({
  query,
  categories,
  maxPriceCredits,
  limit,
  cursor,
  requestId,
  serviceId = null,
}: {
  query: string | null;
  categories: string[];
  maxPriceCredits: number | null;
  limit: number;
  cursor: { rank: number; id: string } | null;
  requestId: string;
  serviceId?: string | null;
}): Promise<
  | { ok: true; services: PublicService[]; nextCursor: string | null }
  | { ok: false }
> {
  // Ask for one more than requested. If it comes back, there is another page,
  // which is cheaper and more accurate than counting the whole result set.
  const { data, error } = await adminClient().rpc("search_services", {
    arg_query: query,
    arg_category_slugs: categories.length > 0 ? categories : null,
    arg_max_price_credits: maxPriceCredits,
    arg_limit: limit + 1,
    arg_cursor_rank: cursor?.rank ?? null,
    arg_cursor_id: cursor?.id ?? null,
    arg_service_id: serviceId,
  });

  if (error) {
    console.error("[api] search_services failed", { requestId, error });
    reportError(error, { where: "api.search_services", requestId });
    return { ok: false };
  }

  const rows = (data ?? []) as SearchRow[];
  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  const last = page.at(-1);

  return {
    ok: true,
    services: page.map(toPublicService),
    nextCursor: hasMore && last ? encodeCursor(last.rank, last.id) : null,
  };
}

/**
 * The discovery shape. No endpoint_url: a caller learns what a service does
 * and what it costs, never where it lives. Routing is the gateway's job.
 *
 * rank is internal. It only means anything relative to one query, so exposing
 * it would invite callers to compare across searches.
 *
 * price_usd is what one call charges, the buyer fee included, as an exact
 * decimal string: the hold takes exactly this. It can land between cents, so
 * it is never price_cents, which stays the provider's own whole-cent price on
 * the management endpoints.
 */
function toPublicService(row: SearchRow) {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    instructions: row.instructions,
    service_type: row.service_type,
    price_usd: creditsToUsdDecimal(row.price_credits),
    version: row.version,
    status: row.status,
    provider_name: row.provider_name,
    categories: row.categories,
    input_schema: row.input_schema,
    output_schema: row.output_schema,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

/**
 * The next page as a URL the caller can GET directly, so an agent never has to
 * reassemble the filters it searched with.
 *
 * Built from VARIS_API_BASE_URL rather than request.url. A proxy can rewrite
 * the host header, and a response that echoes it back hands the caller an
 * origin you do not control.
 */
function buildNextUrl(params: URLSearchParams, cursor: string): string {
  const next = new URLSearchParams(params);
  // The incoming cursor is stale by definition. set() replaces rather than
  // appends, so paging four deep does not accumulate four cursor parameters.
  next.set("cursor", cursor);
  return `${VARIS_API_BASE_URL}/v1/services?${next.toString()}`;
}
