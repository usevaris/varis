import { Suspense } from "react";
import { Skeleton } from "@/app/_shared/components/skeleton";
import { StatCardSkeleton } from "@/app/(protected)/dashboard/_components/stat-card";
import { requirePlatformAdmin } from "@/lib/admin/gate";
import { InvocationsPanel } from "./_components/invocations-panel";
import { OverviewPanel } from "./_components/overview-panel";
import { PlatformPositionPanel } from "./_components/platform-position-panel";
import { ProofPointsPanel } from "./_components/proof-points-panel";
import { RecentSignupsPanel } from "./_components/recent-signups-panel";
import { SignupsPanel } from "./_components/signups-panel";
import { TopServicesPanel } from "./_components/top-services-panel";

// Read-only, platform-wide figures. Each panel fetches its own data in its
// own Suspense boundary, so one failed query leaves the rest standing.
//
// The page checks the admin itself rather than trusting the layout: a layout
// and its page render in parallel, and a layout doesn't re-render on
// navigation.

export default async function AdminPage() {
  const { userId } = await requirePlatformAdmin();

  return (
    <div className="flex flex-col gap-12 px-6 pt-4 pb-24">
      <h1 className="text-lg font-medium">Admin</h1>

      <Suspense fallback={<CardsSkeleton count={3} />}>
        <ProofPointsPanel userId={userId} />
      </Suspense>

      <Suspense fallback={<CardsSkeleton count={6} />}>
        <OverviewPanel userId={userId} />
      </Suspense>

      <Suspense fallback={<CardsSkeleton count={7} />}>
        <PlatformPositionPanel userId={userId} />
      </Suspense>

      <Suspense fallback={<TableSkeleton />}>
        <InvocationsPanel userId={userId} days={30} />
      </Suspense>

      <Suspense fallback={<TableSkeleton />}>
        <TopServicesPanel userId={userId} days={30} />
      </Suspense>

      <Suspense fallback={<TableSkeleton />}>
        <SignupsPanel userId={userId} weeks={12} />
      </Suspense>

      <Suspense fallback={<TableSkeleton />}>
        <RecentSignupsPanel userId={userId} limit={50} />
      </Suspense>
    </div>
  );
}

function CardsSkeleton({ count }: { count: number }) {
  return (
    <div className="flex flex-col gap-3">
      <Skeleton className="h-4 w-28" />
      <div className="grid gap-3 sm:grid-cols-3">
        <StatCardSkeleton count={count} />
      </div>
    </div>
  );
}

function TableSkeleton() {
  return (
    <div className="flex flex-col gap-3">
      <Skeleton className="h-4 w-28" />
      <Skeleton className="h-48 w-full" />
    </div>
  );
}
