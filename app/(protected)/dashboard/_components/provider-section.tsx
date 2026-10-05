"use client";

import { ACTIVITY_WINDOW_DAYS } from "@/lib/constants";
import { formatSuccessRate } from "@/lib/dashboard/metrics";
import { formatCredits } from "@/lib/money";
import {
  balanceQuery,
  FAILURE_REASONS,
  failureBreakdownQuery,
  providerActivityQuery,
} from "@/lib/queries/dashboard";
import type { FailureReason } from "@/lib/queries/invocations";
import { Skeleton } from "@/app/_shared/components/skeleton";
import { Section, SectionError, StatCard, StatCardSkeleton } from "./stat-card";
import { useOpenEarningsPanel } from "./payouts-status";

// Shown only to owners with at least one published service.
//
// Earnings are labelled accrued, never "available" or "balance": they are
// paid by the monthly transfer, not withdrawable on demand, and a number that
// looks withdrawable when it is not is the kind of thing people plan around.

const FAILURE_LABELS: Record<FailureReason, string> = {
  provider_error: "Provider error",
  timeout: "Timeout",
  schema_violation: "Schema violation",
};

// Each reason is a different fix, which is the whole reason this breakdown
// exists rather than one failure count.
const FAILURE_HINTS: Record<FailureReason, string> = {
  provider_error: "Your endpoint errored. Check your logs to learn more.",
  timeout: "APIs didn't answer in time. Optimise for quicker response.",
  schema_violation: "Response did not match the output schema you promised.",
};

export function ProviderSection({
  ownerId,
  publishedServiceCount,
}: {
  ownerId: string;
  publishedServiceCount: number;
}) {
  const activity = providerActivityQuery(ownerId, true);
  const balance = balanceQuery();
  const failures = failureBreakdownQuery(ownerId, true);
  const openEarnings = useOpenEarningsPanel();

  return (
    <Section
      title={`Your services (last ${ACTIVITY_WINDOW_DAYS} days)`}
    >
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {balance.isError
          ? <SectionError>Could not load earnings.</SectionError>
          : balance.isPending
          ? <StatCardSkeleton count={1} />
          : (
            <StatCard
              label="Accrued earnings"
              value={formatCredits(balance.data.available_earnings)}
              hint="Paid out monthly."
              onClick={openEarnings}
            />
          )}

        <StatCard
          label="Published services"
          value={publishedServiceCount}
          href="/services"
        />

        {activity.isError
          ? <SectionError>Could not load service activity.</SectionError>
          : activity.isPending
          ? <StatCardSkeleton count={2} />
          : (
            <>
              <StatCard
                label="Invocations"
                value={activity.data.totalCalls}
              />
              <StatCard
                label="Success rate"
                value={formatSuccessRate(activity.data.successRate)}
                hint={activity.data.successRate === null
                  ? "No completed calls yet."
                  : `${activity.data.successCount} succeeded, ${activity.data.failedCount} failed.`}
              />
            </>
          )}
      </div>

      <FailureBreakdown query={failures} />
    </Section>
  );
}

function FailureBreakdown({
  query,
}: {
  query: ReturnType<typeof failureBreakdownQuery>;
}) {
  const { data, isPending, isError } = query;

  if (
    !isError && !isPending &&
    FAILURE_REASONS.every((reason) => data[reason] === 0)
  ) return null;

  return (
    <div className="rounded-2xl mt-6 border border-amber-500/20 bg-amber-500/3 p-4">
      <p className="text-sm font-medium text-fg/80">
        Why invocations failed, last {ACTIVITY_WINDOW_DAYS} days
      </p>

      {isError
        ? (
          <div className="mt-3">
            <SectionError>Could not load the failure breakdown.</SectionError>
          </div>
        )
        : isPending
        ? (
          <div className="mt-3 flex flex-col gap-2">
            {FAILURE_REASONS.map((reason) => (
              <Skeleton key={reason} className="h-8 w-full rounded-lg" />
            ))}
          </div>
        )
        : (
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            {
              /* All three, including the zeroes: "4 timeouts, 0 schema
                violations" is the comparison a provider is making. */
            }
            {FAILURE_REASONS.map(
              (reason) => (
                <div
                  key={reason}
                  className="flex flex-col items-start gap-2 rounded-xl border border-fg/10 p-3"
                >
                  <span
                    className={`shrink-0 text-base font-medium tabular-nums ${
                      data[reason] === 0 ? "text-fg/40" : ""
                    }`}
                  >
                    {data[reason]}
                  </span>
                  <div className="min-w-0">
                    <p
                      className={`text-sm ${
                        data[reason] === 0 ? "text-fg/50" : ""
                      }`}
                    >
                      {FAILURE_LABELS[reason]}
                    </p>
                    <p className="text-xs mt-2 text-fg/60">
                      {FAILURE_HINTS[reason]}
                    </p>
                  </div>
                </div>
              ),
            )}
          </div>
        )}
    </div>
  );
}
