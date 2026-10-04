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
import React, { Suspense, useState } from "react";
import { Bot, BoxIcon, KeyRound, Plus } from "lucide-react";
import { Button } from "@/app/_shared/components/button";
import { TopUpModal } from "./_components/top-up-modal";
import { TopUpReturnNotice } from "./_components/top-up-return-notice";

// Home is organised by role, not by table. An owner is a consumer, a provider,
// or both, and most are only one — so which sections exist is decided by what
// the owner actually has, and each section fetches its own data so one failed
// count does not blank the page.

export default function DashboardPage() {
  const { data: workspace } = workspaceQuery();
  const roles = rolesQuery(workspace?.id);
  const [topUpOpen, setTopUpOpen] = useState(false);

  return (
    <div className="px-6 h-full overflow-y-auto flex flex-col">
      <div className="sticky top-0 bg-bg pt-3 pb-1 flex items-center justify-between">
        <h1 className="text-lg font-semibold">Dashboard</h1>
        <Button onClick={() => setTopUpOpen(true)} className="py-1.5 px-4">
          <Plus size={16} />
          Top up
        </Button>
      </div>

      <TopUpModal open={topUpOpen} onClose={() => setTopUpOpen(false)} />
      <Suspense>
        <TopUpReturnNotice />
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
    <Section title="Get started">
      <div className="grid gap-4 sm:grid-cols-3">
        <StartCard
          href="/agents"
          icon={<Bot size={24} className="text-fg/60" />}
          title="Connect an agent"
          body="Agents invoke services to complete tasks. Connect your AI client or create an agent key to connect headless agents."
        />
        <StartCard
          href="/services"
          icon={<BoxIcon size={24} className="text-fg/60" />}
          title="Publish a service"
          body="Create services for autonomous agents everywhere. Make agents use your service for free or charge a fee per request."
        />
        <StartCard
          href="/developer"
          icon={<KeyRound size={24} className="text-fg/60" />}
          title="Create an API key"
          body="Publish services directly from the CLI, with SDKs that helps you push services from within your codebase."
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
      className="flex flex-col gap-3 rounded-2xl border border-fg/8 p-4 transition-colors hover:bg-fg/5"
    >
      {icon}
      <p className="text-sm font-semibold">{title}</p>
      <p className="text-xs text-fg/70">{body}</p>
    </Link>
  );
}
