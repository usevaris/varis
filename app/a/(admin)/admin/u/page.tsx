import { Suspense } from "react";
import { requirePlatformAdmin } from "@/lib/admin/gate";
import { RecentSignupsPanel } from "../_components/recent-signups-panel";
import { SignupsPanel } from "../_components/signups-panel";
import { CardsSkeleton, TableSkeleton } from "../_components/skeletons";
import { UsersPanel } from "../_components/users-panel";

// Sign-ups today. Sign-ins, returning users, and active agents land here
// later.

export default async function AdminUsersPage() {
  const { userId } = await requirePlatformAdmin();

  return (
    <div className="flex flex-col gap-12 px-10 pt-6 pb-24">
      <Suspense fallback={<CardsSkeleton count={2} />}>
        <UsersPanel userId={userId} />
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
