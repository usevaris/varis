import "server-only";
import { cache } from "react";
import { adminClient } from "@/lib/supabase/admin";
import { paymentAdapter } from "@/lib/payments/stripe";
import { centsToCredits } from "@/lib/money";

// One reader per admin_ function in supabase/schemas/public/helpers/
// platform_admin.sql. Each takes the verified user's ID first, which the
// database checks against private.platform_admins, and throws on error so the
// panel that called it can show its own failure.
//
// There are no generated database types, so these shapes are written by
// hand with the SQL's column names. Credits and cents are integers.

export interface AdminOverview {
  users_total: number;
  signups_7d: number;
  agents_active: number;
  services_published: number;
  invocations_30d: number;
  invocations_success_30d: number;
  invocations_failed_30d: number;
  outside_spend_credits: number;
  outside_spenders: number;
  /** The same spend less those owners' grants: money they put in. */
  outside_paid_spend_credits: number;
  independent_services: number;
  self_serve_publishes: number;
  topups_total: number;
  topups_total_credits: number;
  topups_by_others: number;
  topups_by_others_credits: number;
}

export interface SignupsWeek {
  /** The Monday the UTC week starts on, as YYYY-MM-DD. */
  week_start: string;
  signups: number;
}

export interface RecentSignup {
  user_id: string;
  email: string;
  first_name: string | null;
  last_name: string | null;
  created_at: string;
  signup_utm_source: string | null;
  signup_utm_medium: string | null;
  signup_utm_campaign: string | null;
  owner_id: string | null;
  active_agents: number;
  published_services: number;
  spent_credits: number;
  topped_up_credits: number;
}

export interface InvocationsDay {
  /** The UTC day, as YYYY-MM-DD. */
  day: string;
  total: number;
  success: number;
  failed: number;
  processing: number;
  provider_error: number;
  timeout: number;
  schema_violation: number;
  gateway_error: number;
  provider_stopped_reporting: number;
  deadline_exceeded: number;
  output_too_large: number;
}

export interface TopService {
  service_id: string;
  name: string;
  slug: string;
  status: string;
  owner_name: string;
  is_admin_owned: boolean;
  calls: number;
  success: number;
  failed: number;
  distinct_consumers: number;
  spend_credits: number;
}

/**
 * In credits, exact. See platform_position for what each figure means. Shared
 * with the reconciliation job, which reads the same function.
 */
export interface PlatformPosition {
  customer_credits: number;
  provider_earnings_credits: number;
  liabilities_credits: number;
  equity_credits: number;
  fees_earned_credits: number;
  withdrawn_credits: number;
  withdrawable_credits: number;
}

/**
 * Cached per request: several panels on one tab read it, and one query
 * serves them all.
 */
export const readAdminOverview = cache(
  async (userId: string): Promise<AdminOverview> => {
    const { data, error } = await adminClient()
      .rpc("admin_overview", { arg_user_id: userId })
      .single<AdminOverview>();
    if (error) throw error;
    return data;
  },
);

export async function readSignupsByWeek(
  userId: string,
  weeks: number,
): Promise<SignupsWeek[]> {
  const { data, error } = await adminClient()
    .rpc("admin_signups_by_week", { arg_user_id: userId, arg_weeks: weeks });
  if (error) throw error;
  return (data ?? []) as SignupsWeek[];
}

export async function readRecentSignups(
  userId: string,
  limit: number,
): Promise<RecentSignup[]> {
  const { data, error } = await adminClient()
    .rpc("admin_recent_signups", { arg_user_id: userId, arg_limit: limit });
  if (error) throw error;
  return (data ?? []) as RecentSignup[];
}

export async function readInvocationsByDay(
  userId: string,
  days: number,
): Promise<InvocationsDay[]> {
  const { data, error } = await adminClient()
    .rpc("admin_invocations_by_day", { arg_user_id: userId, arg_days: days });
  if (error) throw error;
  return (data ?? []) as InvocationsDay[];
}

export async function readTopServices(
  userId: string,
  days: number,
  limit: number,
): Promise<TopService[]> {
  const { data, error } = await adminClient()
    .rpc("admin_top_services", {
      arg_user_id: userId,
      arg_days: days,
      arg_limit: limit,
    });
  if (error) throw error;
  return (data ?? []) as TopService[];
}

/**
 * The platform position against Stripe's balance right now. Stripe is asked
 * first, so a bad key fails here without touching the database.
 */
export async function readPlatformPosition(
  userId: string,
): Promise<PlatformPosition> {
  const balanceCents = await paymentAdapter().platformBalanceCents();
  const { data, error } = await adminClient()
    .rpc("admin_platform_position", {
      arg_user_id: userId,
      arg_stripe_balance_credits: centsToCredits(balanceCents),
    })
    .single<PlatformPosition>();
  if (error) throw error;
  return data;
}
