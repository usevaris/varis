import { Suspense } from "react";
import { requirePlatformAdmin } from "@/lib/admin/gate";
import { OverviewPanel } from "./_components/overview-panel";
import { ProofPointsPanel } from "./_components/proof-points-panel";
import { CardsSkeleton } from "./_components/skeletons";

// Read-only, platform-wide figures, one tab per area. Each panel fetches its
// own data in its own Suspense boundary, so one failed query leaves the rest
// standing.
//
// Every tab checks the admin itself rather than trusting the layout: a layout
// and its page render in parallel, and a layout doesn't re-render on
// navigation.

export default async function AdminOverviewPage() {
  const { userId } = await requirePlatformAdmin();

  return (
    <div className="flex flex-col gap-12 px-10 pt-6 pb-24">
      <Suspense fallback={<CardsSkeleton count={3} />}>
        <ProofPointsPanel userId={userId} />
      </Suspense>

      <Suspense fallback={<CardsSkeleton count={4} />}>
        <OverviewPanel userId={userId} />
      </Suspense>
    </div>
  );
}
