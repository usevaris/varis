import { Suspense } from "react";
import { requirePlatformAdmin } from "@/lib/admin/gate";
import { TableSkeleton } from "../_components/skeletons";
import { TopServicesPanel } from "../_components/top-services-panel";

export default async function AdminServicesPage() {
  const { userId } = await requirePlatformAdmin();

  return (
    <div className="flex flex-col gap-12 px-10 pt-6 pb-24">
      <Suspense fallback={<TableSkeleton />}>
        <TopServicesPanel userId={userId} days={30} />
      </Suspense>
    </div>
  );
}
