"use client";

import { ACTIVITY_WINDOW_DAYS } from "@/lib/constants";
import { formatSuccessRate } from "@/lib/dashboard/metrics";
import { consumerActivityQuery } from "@/lib/queries/dashboard";
import {
  Section,
  SectionError,
  StatCard,
  StatCardSkeleton,
} from "./stat-card";

// Shown only to owners who actually have agents. Someone who only publishes
// services has no use for a calls-made panel, and a row of zeroes reads as a
// broken dashboard rather than an inapplicable one.

export function ConsumerSection({
  ownerId,
  agentCount,
}: {
  ownerId: string;
  agentCount: number;
}) {
  const { data, isPending, isError } = consumerActivityQuery(ownerId, true);

  return (
    <Section
      title="Your agents"
      description={`Calls your agents made in the last ${ACTIVITY_WINDOW_DAYS} days.`}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        {isError
          ? <SectionError>Could not load agent activity.</SectionError>
          : isPending
          ? <StatCardSkeleton count={3} />
          : (
            <>
              <StatCard label="Calls made" value={data.totalCalls} />
              <StatCard
                label="Success rate"
                value={formatSuccessRate(data.successRate)}
                hint={data.successRate === null
                  ? "No completed calls yet."
                  : `${data.successCount} succeeded, ${data.failedCount} failed.`}
              />
              <StatCard label="Agents" value={agentCount} href="/agents" />
            </>
          )}
      </div>
    </Section>
  );
}
