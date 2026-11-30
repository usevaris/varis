import { browserClient } from "@/lib/supabase/client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  pageRange,
  REQUESTS_QUERY_OPTIONS,
  toRequestsPage,
  type InvocationStatus,
  type RequestsPage,
} from "@/lib/queries/invocations";

const FIVE_MINUTES = 5 * 60 * 1000;

// --- Types -----------------------------------------------------------------

export type CategoryScope = "all" | "listed";

interface AgentUser {
  first_name: string | null;
  last_name: string | null;
}

export interface AgentCredentialRow {
  id: string;
  display_prefix: string | null;
  credential_type: string;
  revoked_at: string | null;
  created_at: string;
  last_used_at: string | null;
  expires_at: string | null;
}

export interface AgentListRow {
  id: string;
  name: string;
  category_scope: CategoryScope;
  daily_credit_limit: number | null;
  per_call_credit_limit: number | null;
  revoked_at: string | null;
  created_at: string;
  created_by_user_id: string | null;
  /** Set for agents connected through OAuth: the client's CIMD URL. */
  client_id: string | null;
  agent_credentials: { display_prefix: string | null }[];
  users: AgentUser | null;
}

export interface AgentDetail {
  id: string;
  name: string;
  client_name: string | null;
  client_id: string | null;
  category_scope: CategoryScope;
  daily_credit_limit: number | null;
  per_call_credit_limit: number | null;
  revoked_at: string | null;
  created_at: string;
  created_by_user_id: string | null;
  users: AgentUser | null;
  agent_categories: { category_slug: string }[];
  credentials: AgentCredentialRow[];
}

export interface ServiceCategory {
  slug: string;
  label: string;
}

/**
 * One invocation made by the agent. service and provider come from rows owned
 * by the provider, so RLS returns null for them unless the caller is also a
 * member of the provider's owner.
 *
 * charge is the invocation's own transaction row, what the owner paid with
 * the fee included. Null for a free call, which writes no row.
 */
export interface AgentRequestRow {
  id: string;
  status: InvocationStatus;
  progress_percent: number | null;
  charge: { credits: number; status: "hold" | "settled" | "failed" } | null;
  created_at: string;
  service: { name: string } | null;
  provider: { name: string } | null;
}

// --- Query keys --------------------------------------------------------------
//
// Keyed by agent_id so navigating between agent pages reuses the cache instead
// of refetching, and mutations can target one agent's cache entry directly.

export const agentsListQueryKey = ["agents", "list"] as const;
export const agentDetailQueryKey = (agentId: string) =>
  ["agents", agentId, "detail"] as const;
export const agentRequestsQueryKey = (agentId: string, page: number) =>
  ["agents", agentId, "requests", page] as const;
export const serviceCategoriesQueryKey = ["service-categories"] as const;

// --- Fetchers ----------------------------------------------------------------

async function fetchAgentsList(): Promise<AgentListRow[]> {
  const supabase = browserClient();
  const { data, error } = await supabase
    .from("agents")
    .select(
      `id, name, category_scope, daily_credit_limit, per_call_credit_limit,
       revoked_at, created_at, created_by_user_id, client_id,
       agent_credentials ( display_prefix ),
       users ( first_name, last_name )`,
    )
    .order("created_at", { ascending: false });

  if (error) throw error;
  return data as unknown as AgentListRow[];
}

async function fetchAgentDetail(agentId: string): Promise<AgentDetail> {
  const supabase = browserClient();

  const [agentResult, credentialsResult] = await Promise.all([
    supabase
      .from("agents")
      // Client identity lives on agents, not the credential: an OAuth
      // agent's access tokens come and go every hour.
      .select(
        `id, name, client_name, client_id, category_scope, daily_credit_limit,
         per_call_credit_limit, revoked_at, created_at, created_by_user_id,
         users ( first_name, last_name ),
         agent_categories ( category_slug )`,
      )
      .eq("id", agentId)
      .maybeSingle(),
    supabase
      .from("agent_credentials")
      .select(
        "id, display_prefix, credential_type, revoked_at, created_at, last_used_at, expires_at",
      )
      .eq("agent_id", agentId)
      .order("created_at", { ascending: false }),
  ]);

  if (agentResult.error) throw agentResult.error;
  if (credentialsResult.error) throw credentialsResult.error;
  if (!agentResult.data) throw new Error("Agent not found");

  return {
    ...agentResult.data,
    users: agentResult.data.users as unknown as AgentUser | null,
    credentials: credentialsResult.data ?? [],
  };
}

/**
 * The categories a service may take, for the service form and an agent's
 * category scope. categories also holds skill-only ones, which neither
 * accepts: a service tagged with one is rejected, and agent scope gates
 * services.
 */
async function fetchServiceCategories(): Promise<ServiceCategory[]> {
  const supabase = browserClient();
  const { data, error } = await supabase
    .from("categories")
    .select("slug, label")
    .contains("domains", ["service"])
    .order("sort_order", { ascending: true });

  if (error) throw error;
  return data;
}

async function fetchAgentRequests(
  agentId: string,
  page: number,
): Promise<RequestsPage<AgentRequestRow>> {
  const supabase = browserClient();
  const [from, to] = pageRange(page);
  // invocations has two foreign keys to owners, so the provider embed names
  // the one it follows.
  const { data, error } = await supabase
    .from("invocations")
    .select(
      `id, status, progress_percent, created_at,
       charges:transactions ( credits, status ),
       service:services ( name ),
       provider:owners!invocations_provider_owner_id_fkey ( name )`,
    )
    .eq("agent_id", agentId)
    .eq("charges.transaction_type", "invocation")
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(from, to);

  if (error) throw error;
  // One invocation row per call at most, by transactions_one_per_invocation_idx.
  const rows = (data as unknown as (
    Omit<AgentRequestRow, "charge"> & { charges: AgentRequestRow["charge"][] }
  )[]).map(({ charges, ...row }) => ({ ...row, charge: charges[0] ?? null }));
  return toRequestsPage(rows);
}

// --- Queries -------------------------------------------------------------

/** Long staleTime: creating or revoking an agent invalidates this explicitly. */
export function agentsListQuery() {
  return useQuery({
    queryKey: agentsListQueryKey,
    queryFn: fetchAgentsList,
    staleTime: FIVE_MINUTES,
  });
}

/** Metadata rarely changes, so this refetches sparingly; mutations patch the cache directly. */
export function agentDetailQuery(agentId: string) {
  return useQuery({
    queryKey: agentDetailQueryKey(agentId),
    queryFn: () => fetchAgentDetail(agentId),
    staleTime: FIVE_MINUTES,
    gcTime: FIVE_MINUTES,
  });
}

/** Polls while on screen; see REQUESTS_QUERY_OPTIONS for the timings. */
export function agentRequestsQuery(agentId: string, page: number) {
  return useQuery({
    queryKey: agentRequestsQueryKey(agentId, page),
    queryFn: () => fetchAgentRequests(agentId, page),
    ...REQUESTS_QUERY_OPTIONS,
  });
}

/** categories is a closed, fixed list (see its schema comment), safe to cache indefinitely. */
export function serviceCategoriesQuery() {
  return useQuery({
    queryKey: serviceCategoriesQueryKey,
    queryFn: fetchServiceCategories,
    staleTime: Infinity,
  });
}

// --- Mutations ---------------------------------------------------------------
//
// These go straight through the browser client rather than a server action:
// agents_update and agent_categories insert/delete are already scoped to
// `authenticated` by RLS, so there's no need for a server round-trip, and
// patching the query cache on success avoids an extra refetch.

export function useUpdateAgentLimits(agentId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: {
      dailyCreditLimit: number | null;
      perCallCreditLimit: number | null;
    }) => {
      const supabase = browserClient();
      const { error } = await supabase
        .from("agents")
        .update({
          daily_credit_limit: input.dailyCreditLimit,
          per_call_credit_limit: input.perCallCreditLimit,
        })
        .eq("id", agentId);

      if (error) throw error;
      return input;
    },
    onSuccess: (input) => {
      queryClient.setQueryData(
        agentDetailQueryKey(agentId),
        (prev: AgentDetail | undefined) =>
          prev
            ? {
              ...prev,
              daily_credit_limit: input.dailyCreditLimit,
              per_call_credit_limit: input.perCallCreditLimit,
            }
            : prev,
      );
    },
  });
}

export function useUpdateAgentCategories(agentId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: {
      categoryScope: CategoryScope;
      categorySlugs: string[];
    }) => {
      const supabase = browserClient();

      const { error: scopeError } = await supabase
        .from("agents")
        .update({ category_scope: input.categoryScope })
        .eq("id", agentId);
      if (scopeError) throw scopeError;

      // Simplest correct approach: clear and re-write the listed set. Ignored
      // entirely by the gateway when scope is 'all', so this is safe either way.
      const { error: deleteError } = await supabase
        .from("agent_categories")
        .delete()
        .eq("agent_id", agentId);
      if (deleteError) throw deleteError;

      if (input.categoryScope === "listed" && input.categorySlugs.length > 0) {
        const { error: insertError } = await supabase
          .from("agent_categories")
          .insert(
            input.categorySlugs.map((slug) => ({
              agent_id: agentId,
              category_slug: slug,
            })),
          );
        if (insertError) throw insertError;
      }

      return input;
    },
    onSuccess: (input) => {
      queryClient.setQueryData(
        agentDetailQueryKey(agentId),
        (prev: AgentDetail | undefined) =>
          prev
            ? {
              ...prev,
              category_scope: input.categoryScope,
              agent_categories: input.categorySlugs.map((slug) => ({
                category_slug: slug,
              })),
            }
            : prev,
      );
    },
  });
}

export function useRevokeAgent(agentId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async () => {
      const supabase = browserClient();
      const revokedAt = new Date().toISOString();
      const { error } = await supabase
        .from("agents")
        .update({ revoked_at: revokedAt })
        .eq("id", agentId);

      if (error) throw error;
      return revokedAt;
    },
    onSuccess: (revokedAt) => {
      queryClient.setQueryData(
        agentDetailQueryKey(agentId),
        (prev: AgentDetail | undefined) =>
          prev ? { ...prev, revoked_at: revokedAt } : prev,
      );
      // The list shows revoked status too, and revokes are rare — a full
      // refetch here is cheap and simpler than patching every cached row.
      queryClient.invalidateQueries({ queryKey: agentsListQueryKey });
    },
  });
}
