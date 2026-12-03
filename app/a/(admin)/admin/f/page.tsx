import { Suspense } from "react";
import { requirePlatformAdmin } from "@/lib/admin/gate";
import { PlatformPositionPanel } from "../_components/platform-position-panel";
import { GrantCouponsPanel } from "../_components/grant-coupons-panel";
import { CardsSkeleton } from "../_components/skeletons";
import { TopupsPanel } from "../_components/topups-panel";

export default async function AdminFinancePage() {
  const { userId } = await requirePlatformAdmin();

  return (
    <div className="flex flex-col gap-12 px-10 pt-6 pb-24">
      <Suspense fallback={<CardsSkeleton count={7} />}>
        <PlatformPositionPanel userId={userId} />
      </Suspense>

      <Suspense fallback={<CardsSkeleton count={2} />}>
        <TopupsPanel userId={userId} />
      </Suspense>

      <Suspense fallback={<CardsSkeleton count={1} />}>
        <GrantCouponsPanel userId={userId} limit={50} />
      </Suspense>
    </div>
  );
}
