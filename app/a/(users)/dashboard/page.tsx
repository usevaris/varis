"use client";

import { StickyHeaderHeight } from "@/app/_shared/components/sticky-header-height";
import { Bot, BoxIcon, Puzzle } from "lucide-react";
import Link from "next/link";
import { Skeleton } from "@/app/_shared/components/skeleton";
import { workspaceQuery } from "@/lib/queries/identity";
import { rolesQuery } from "@/lib/queries/dashboard";
import { BalancePanel } from "./_components/balance-panel";
import { ConsumerSection } from "./_components/consumer-section";
import { ProviderSection } from "./_components/provider-section";
import { RecentTransactions } from "./_components/recent-transactions";
import { Section, SectionError } from "./_components/stat-card";
import React, { Suspense } from "react";
import { TopUpReturnNotice } from "./_components/top-up-return-notice";
import { EarningsPanel } from "./_components/earnings-panel";

// Home is organised by role, not by table. An owner is a consumer, a provider,
// or both, and most are only one — so which sections exist is decided by what
// the owner actually has, and each section fetches its own data so one failed
// count does not blank the page.

export default function DashboardPage() {
  const { data: workspace } = workspaceQuery();
  const roles = rolesQuery(workspace?.id);

  return (
    <div className="px-6 pb-16 h-full overflow-y-auto flex flex-col">
      <div className="sticky top-0 z-30 bg-bg pt-3 pb-1 flex items-center justify-between">
        <StickyHeaderHeight />
        <h1 className="text-lg font-medium">Dashboard</h1>
      </div>

      <Suspense>
        <TopUpReturnNotice />
        <EarningsPanel />
      </Suspense>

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
          (_, i) => <Skeleton key={i} className="h-24 w-full" />,
        )}
      </div>
    </div>
  );
}

/**
 * A brand-new owner has nothing yet: no credits, no services. There are
 * exactly two things they can do next, so the page says both rather than
 * showing empty consumer and provider panels. Either one earns the owner its
 * $2 first-action grant.
 */
function GettingStarted() {
  return (
    <Section title="Get started">
      <div className="grid gap-4 sm:grid-cols-3">
        <StartCard
          href="/a/agents"
          icon={<Bot size={24} className="text-fg/60" />}
          title="Connect an agent"
          body="Agents invoke services to complete tasks. Connect your AI client or create an agent key to connect headless agents."
        />
        <StartCard
          href="/a/services"
          icon={<BoxIcon size={24} className="text-fg/60" />}
          title="Publish a service"
          body="Create services for autonomous agents everywhere. Make agents use your service for free or charge a fee per request."
        />
        <StartCard
          href="/a/skills"
          icon={<Puzzle size={24} className="text-fg/60" />}
          title="Publish a skill"
          body="Connect a GitHub repository, and every push to main delivers your skill's latest version to agents."
        />
      </div>
    </Section>
  );
}

function StartCard({
  href,
  title,
  icon,
  body,
}: {
  href: string;
  title: string;
  body: string;
  icon: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      className="flex flex-col gap-3 border border-fg/8 p-4 transition-colors hover:bg-fg/5"
    >
      {icon}
      <p className="text-sm font-medium">{title}</p>
      <p className="text-xs text-fg/70">{body}</p>
    </Link>
  );
}
