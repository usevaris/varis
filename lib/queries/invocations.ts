import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { browserClient } from "@/lib/supabase/client";

// Shared by the agent and service request tables. Each page keeps its own
// query key (see agent.ts and services.ts); this holds what they have in common.

export type InvocationStatus = "processing" | "success" | "failed";

export type FailureReason =
  | "provider_error"
  | "timeout"
  | "schema_violation"
  | "gateway_error"
  | "provider_stopped_reporting"
  | "deadline_exceeded"
  | "output_too_large";

/**
 * The reasons a provider is answerable for. gateway_error is Varis failing
 * before the provider was called, so provider metrics leave it out.
 */
export type ProviderFailureReason = Exclude<FailureReason, "gateway_error">;

export const REQUESTS_PAGE_SIZE = 25;

export interface RequestsPage<T> {
  rows: T[];
  hasNextPage: boolean;
}

/**
 * Invocations land fast, so the table polls every 30s while it is on screen
 * (background tabs pause). gcTime is short so a page the user has left is
 * dropped from memory within a minute instead of piling up across agents and
 * services. Paging keeps the previous rows up until the next page arrives.
 */
export const REQUESTS_QUERY_OPTIONS = {
  refetchInterval: 30 * 1000,
  staleTime: 15 * 1000,
  gcTime: 60 * 1000,
  placeholderData: keepPreviousData,
} as const;

/** Range for a page, one row past its end so hasNextPage needs no count query. */
export function pageRange(page: number): [number, number] {
  const from = page * REQUESTS_PAGE_SIZE;
  return [from, from + REQUESTS_PAGE_SIZE];
}

export function toRequestsPage<T>(rows: T[]): RequestsPage<T> {
  return {
    rows: rows.slice(0, REQUESTS_PAGE_SIZE),
    hasNextPage: rows.length > REQUESTS_PAGE_SIZE,
  };
}

// --- Detail ------------------------------------------------------------------

/**
 * Everything the invocation side panel shows. Providers see this too, so it
 * reads nothing from agents beyond agent_id (consumer privacy). service is an
 * embed through RLS and is null when the viewer cannot read that row.
 */
export interface InvocationDetail {
  id: string;
  request_id: string;
  idempotency_key: string;
  price_credits: number;
  status: InvocationStatus;
  failure_reason: FailureReason | null;
  /** Set by the provider while an accepted call runs. */
  progress_percent: number | null;
  provider_status_code: number | null;
  created_at: string;
  provider_started_at: string | null;
  provider_completed_at: string | null;
  completed_at: string | null;
  service_id: string;
  provider_owner_id: string;
  agent_id: string;
  service: {
    name: string;
    slug: string;
    service_type: string;
    published_at: string | null;
    service_category_assignments: { category_slug: string }[];
  } | null;
  provider: { name: string } | null;
}

export const invocationDetailQueryKey = (invocationId: string) =>
  ["invocations", invocationId, "detail"] as const;

async function fetchInvocationDetail(
  invocationId: string,
): Promise<InvocationDetail> {
  const supabase = browserClient();
  const { data, error } = await supabase
    .from("invocations")
    .select(
      `id, request_id, idempotency_key, price_credits, status, failure_reason,
       progress_percent, provider_status_code, created_at, provider_started_at,
       provider_completed_at, completed_at, service_id, provider_owner_id,
       agent_id,
       service:services (
         name, slug, published_at, service_type,
         service_category_assignments ( category_slug )
       ),
       provider:owners!invocations_provider_owner_id_fkey ( name )`,
    )
    .eq("id", invocationId)
    .maybeSingle();

  if (error) throw error;
  if (!data) throw new Error("Invocation not found");
  return data as unknown as InvocationDetail;
}

/**
 * A finished invocation never changes, so it is only refetched while still
 * processing. Dropped a minute after the panel closes, like the tables.
 */
export function invocationDetailQuery(invocationId: string | null) {
  return useQuery({
    queryKey: invocationDetailQueryKey(invocationId ?? ""),
    queryFn: () => fetchInvocationDetail(invocationId!),
    enabled: invocationId !== null,
    staleTime: 15 * 1000,
    gcTime: 60 * 1000,
    refetchInterval: (query) =>
      query.state.data?.status === "processing" ? 5 * 1000 : false,
  });
}
