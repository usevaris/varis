import { type QueryClient, useQuery } from "@tanstack/react-query";
import { browserClient } from "@/lib/supabase/client";
import {
  activityWindowStart,
  type OwnerRoles,
  resolveRoles,
  successRate,
} from "@/lib/dashboard/metrics";
import type { ProviderFailureReason } from "@/lib/queries/invocations";
import {
  fetchWorkspace,
  workspaceQuery,
  workspaceQueryKey,
} from "@/lib/queries/identity";

// Everything the dashboard home reads. One query per section, so a section
// that fails leaves the rest of the page standing.
//
// EVERY COUNT IS FILTERED BY OWNER, even where RLS would already do it.
// services_select_member exposes every *published* service on the platform to
// every signed-in user, so an unfiltered count of published services would
// report the whole marketplace as this owner's. invocations are readable from
// both sides of a call, so the consumer and provider counts have to name which
// side they mean rather than relying on the policy.
//
// No sums and no group-by anywhere: PostgREST aggregates are off, so these are
// head counts with filters. Anything needing a total over a date range needs
// SQL and is deliberately absent.

const ONE_MINUTE = 60 * 1000;

// --- Balances ----------------------------------------------------------------

export interface BalanceSummary {
  available_credits: number;
  settled_credits: number;
  available_earnings: number;
  settled_earnings: number;
  /** Credits promised to calls in flight. Never negative. */
  held_credits: number;
}

export const balanceQueryKey = (ownerId: string) =>
  ["balances", ownerId, "summary"] as const;

// balances is a security_invoker view over owners, so it shows one row for
// every owner the caller can see, published providers included. Unfiltered,
// .single() fails for anyone once another owner publishes.
async function fetchBalance(ownerId: string): Promise<BalanceSummary> {
  const supabase = browserClient();
  const { data, error } = await supabase
    .from("balances")
    .select(
      "available_credits, settled_credits, available_earnings, settled_earnings",
    )
    .eq("owner_id", ownerId)
    .single();

  if (error) throw error;

  // settled excludes open holds, available subtracts them, so the difference
  // is exactly what is reserved right now.
  return {
    ...data,
    held_credits: data.settled_credits - data.available_credits,
  };
}

/**
 * Waits between balance checks after a top-up, about 19 seconds in all.
 * Stripe's webhook usually lands within a second or two; the tail covers a
 * slow one without polling for long.
 */
const CREDIT_CHECK_DELAYS_MS = [1_000, 2_000, 3_000, 5_000, 8_000];

/**
 * After a top-up is paid, rechecks the balance until the webhook's credit
 * shows, then refreshes the transaction lists too. Resolves true once the
 * balance rose, false if it hadn't by the last check; the regular poll picks
 * it up after that.
 *
 * A payment taken by Checkout may already be credited by the time the
 * dashboard loads. Then the balance never rises from here, and this simply
 * runs out its checks.
 */
export async function refreshBalanceUntilCredited(
  queryClient: QueryClient,
): Promise<boolean> {
  const { id: ownerId } = await queryClient.ensureQueryData({
    queryKey: workspaceQueryKey,
    queryFn: fetchWorkspace,
  });
  const before = await queryClient.ensureQueryData({
    queryKey: balanceQueryKey(ownerId),
    queryFn: () => fetchBalance(ownerId),
  });

  let credited = false;
  for (const delay of CREDIT_CHECK_DELAYS_MS) {
    await new Promise((resolve) => setTimeout(resolve, delay));
    const now = await queryClient.fetchQuery({
      queryKey: balanceQueryKey(ownerId),
      queryFn: () => fetchBalance(ownerId),
      staleTime: 0,
    });
    if (now.available_credits > before.available_credits) {
      credited = true;
      break;
    }
  }

  void queryClient.invalidateQueries({ queryKey: ["transactions"] });
  return credited;
}

/** Balances move on every call, so this refetches on a short poll. */
export function balanceQuery() {
  const ownerId = workspaceQuery().data?.id;
  return useQuery({
    queryKey: balanceQueryKey(ownerId ?? ""),
    queryFn: () => fetchBalance(ownerId!),
    enabled: ownerId !== undefined,
    staleTime: 15 * 1000,
    refetchInterval: 30 * 1000,
  });
}

// --- Roles -------------------------------------------------------------------

export interface RoleCounts extends OwnerRoles {
  agentCount: number;
  publishedServiceCount: number;
}

export const rolesQueryKey = (ownerId: string) =>
  ["dashboard", ownerId, "roles"] as const;

async function fetchRoleCounts(ownerId: string): Promise<RoleCounts> {
  const supabase = browserClient();

  const [agents, services] = await Promise.all([
    supabase
      .from("agents")
      .select("id", { count: "exact", head: true })
      .eq("owner_id", ownerId)
      .is("revoked_at", null),
    supabase
      .from("services")
      .select("id", { count: "exact", head: true })
      .eq("owner_id", ownerId)
      .eq("status", "published"),
  ]);

  if (agents.error) throw agents.error;
  if (services.error) throw services.error;

  const agentCount = agents.count ?? 0;
  const publishedServiceCount = services.count ?? 0;

  return {
    agentCount,
    publishedServiceCount,
    ...resolveRoles({ agentCount, publishedServiceCount }),
  };
}

export function rolesQuery(ownerId: string | undefined) {
  return useQuery({
    queryKey: rolesQueryKey(ownerId ?? ""),
    queryFn: () => fetchRoleCounts(ownerId!),
    enabled: ownerId !== undefined,
    staleTime: ONE_MINUTE,
  });
}

// --- Activity ----------------------------------------------------------------

export interface ActivitySummary {
  totalCalls: number;
  successCount: number;
  failedCount: number;
  /** Null when nothing has completed yet; see successRate. */
  successRate: number | null;
}

export type FailureBreakdown = Record<ProviderFailureReason, number>;

export const FAILURE_REASONS: ProviderFailureReason[] = [
  "provider_error",
  "timeout",
  "schema_violation",
  "provider_stopped_reporting",
  "deadline_exceeded",
  "output_too_large",
];

/**
 * Shown even at zero, because every service can hit them. The rest only
 * happen to long-running calls or large outputs, so they appear once they
 * have happened.
 */
export const ALWAYS_SHOWN_FAILURE_REASONS: ProviderFailureReason[] = [
  "provider_error",
  "timeout",
  "schema_violation",
];

/** Which side of the call an owner is being counted on. */
type Side = "agent_owner_id" | "provider_owner_id";

async function fetchActivity(
  ownerId: string,
  side: Side,
): Promise<ActivitySummary> {
  const supabase = browserClient();
  const since = activityWindowStart();

  function scoped(status?: string) {
    let query = supabase
      .from("invocations")
      .select("id", { count: "exact", head: true })
      .eq(side, ownerId)
      .gte("created_at", since);
    // A gateway_error never reached the provider, so it isn't one of their
    // calls. The consumer's call still failed, so their side counts it.
    if (side === "provider_owner_id") {
      query = query.or("failure_reason.is.null,failure_reason.neq.gateway_error");
    }
    return status ? query.eq("status", status) : query;
  }

  const [total, succeeded, failed] = await Promise.all([
    scoped(),
    scoped("success"),
    scoped("failed"),
  ]);

  if (total.error) throw total.error;
  if (succeeded.error) throw succeeded.error;
  if (failed.error) throw failed.error;

  const successCount = succeeded.count ?? 0;
  const failedCount = failed.count ?? 0;

  return {
    totalCalls: total.count ?? 0,
    successCount,
    failedCount,
    successRate: successRate({ successCount, failedCount }),
  };
}

export const consumerActivityQueryKey = (ownerId: string) =>
  ["dashboard", ownerId, "activity", "consumer"] as const;

export const providerActivityQueryKey = (ownerId: string) =>
  ["dashboard", ownerId, "activity", "provider"] as const;

export function consumerActivityQuery(
  ownerId: string | undefined,
  enabled: boolean,
) {
  return useQuery({
    queryKey: consumerActivityQueryKey(ownerId ?? ""),
    queryFn: () => fetchActivity(ownerId!, "agent_owner_id"),
    enabled: enabled && ownerId !== undefined,
    staleTime: ONE_MINUTE,
  });
}

export function providerActivityQuery(
  ownerId: string | undefined,
  enabled: boolean,
) {
  return useQuery({
    queryKey: providerActivityQueryKey(ownerId ?? ""),
    queryFn: () => fetchActivity(ownerId!, "provider_owner_id"),
    enabled: enabled && ownerId !== undefined,
    staleTime: ONE_MINUTE,
  });
}

// --- Failure breakdown -------------------------------------------------------

export const failureBreakdownQueryKey = (ownerId: string) =>
  ["dashboard", ownerId, "failures"] as const;

/** One filtered count per reason. A group-by would need SQL, which this layer has not. */
async function fetchFailureBreakdown(
  ownerId: string,
): Promise<FailureBreakdown> {
  const supabase = browserClient();
  const since = activityWindowStart();

  const results = await Promise.all(
    FAILURE_REASONS.map((reason) =>
      supabase
        .from("invocations")
        .select("id", { count: "exact", head: true })
        .eq("provider_owner_id", ownerId)
        .eq("status", "failed")
        .eq("failure_reason", reason)
        .gte("created_at", since)
    ),
  );

  const breakdown = {} as FailureBreakdown;
  results.forEach((result, i) => {
    if (result.error) throw result.error;
    breakdown[FAILURE_REASONS[i]] = result.count ?? 0;
  });

  return breakdown;
}

export function failureBreakdownQuery(
  ownerId: string | undefined,
  enabled: boolean,
) {
  return useQuery({
    queryKey: failureBreakdownQueryKey(ownerId ?? ""),
    queryFn: () => fetchFailureBreakdown(ownerId!),
    enabled: enabled && ownerId !== undefined,
    staleTime: ONE_MINUTE,
  });
}
