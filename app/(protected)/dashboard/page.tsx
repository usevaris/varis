"use client";

import Link from "next/link";
import { Skeleton } from "@/app/_shared/components/skeleton";
import { workspaceQuery } from "@/lib/queries/identity";
import { rolesQuery } from "@/lib/queries/dashboard";
import { BalancePanel } from "./_components/balance-panel";
import { ConsumerSection } from "./_components/consumer-section";
import { ProviderSection } from "./_components/provider-section";
import { RecentTransactions } from "./_components/recent-transactions";
import { Section, SectionError } from "./_components/stat-card";

// Home is organised by role, not by table. An owner is a consumer, a provider,
// or both, and most are only one — so which sections exist is decided by what
// the owner actually has, and each section fetches its own data so one failed
// count does not blank the page.

export default function DashboardPage() {
  const { data: workspace } = workspaceQuery();
  const roles = rolesQuery(workspace?.id);

  return (
    <div className="px-6 h-full overflow-y-auto flex flex-col">
      <div className="sticky top-0 bg-bg pt-3 pb-1 flex items-center justify-between">
        <h1 className="text-lg font-semibold">Dashboard</h1>
      </div>

      <div className="flex flex-col gap-12 pt-4 pb-24">
        <BalancePanel />

        {roles.isError
          ? (
            <Section title="Activity">
              <SectionError>
                Could not load your workspace activity.
              </SectionError>
            </Section>
          )
          : roles.isPending
          ? <RolesSkeleton />
          : (
            <>
              {roles.data.isConsumer && workspace && (
                <ConsumerSection
                  ownerId={workspace.id}
                  agentCount={roles.data.agentCount}
                />
              )}
              {roles.data.isProvider && workspace && (
                <ProviderSection
                  ownerId={workspace.id}
                  publishedServiceCount={roles.data.publishedServiceCount}
                />
              )}
              {roles.data.isNew && <GettingStarted />}
            </>
          )}

        <RecentTransactions />
      </div>
    </div>
  );
}

function RolesSkeleton() {
  return (
    <div className="flex flex-col gap-3">
      <Skeleton className="h-4 w-28" />
      <div className="grid gap-3 sm:grid-cols-3">
        {Array.from(
          { length: 3 },
          (_, i) => <Skeleton key={i} className="h-24 w-full rounded-2xl" />,
        )}
      </div>
    </div>
  );
}

/**
 * A brand-new owner has a signup grant and nothing else. There are exactly two
 * things they can do next, so the page says both rather than showing empty
 * consumer and provider panels.
 */
function GettingStarted() {
  return (
    <Section
      title="Get started"
      description="Two ways in. You can do either, or both."
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <StartCard
          href="/agents"
          title="Connect an agent"
          body="Agents spend your credits to call services they need — data, tools, compute. Connect an AI client or create an agent key for a headless one."
        />
        <StartCard
          href="/services"
          title="Publish a service"
          body="One endpoint, one price, one input and output shape. Agents discover it by category and you earn each time one calls it."
        />
      </div>
    </Section>
  );
}

function StartCard({
  href,
  title,
  body,
}: {
  href: string;
  title: string;
  body: string;
}) {
  return (
    <Link
      href={href}
      className="flex flex-col gap-1.5 rounded-2xl border border-fg/8 p-4 transition-colors hover:bg-fg/5"
    >
      <p className="text-sm font-semibold">{title}</p>
      <p className="text-xs text-fg/70">{body}</p>
    </Link>
  );
}
