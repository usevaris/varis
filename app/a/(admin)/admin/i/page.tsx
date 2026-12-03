import { Suspense } from "react";
import { requirePlatformAdmin } from "@/lib/admin/gate";
import { InvocationsPanel } from "../_components/invocations-panel";
import { TableSkeleton } from "../_components/skeletons";

export default async function AdminInvocationsPage() {
  const { userId } = await requirePlatformAdmin();

  return (
    <div className="flex flex-col gap-12 px-10 pt-6 pb-24">
      <Suspense fallback={<TableSkeleton />}>
        <InvocationsPanel userId={userId} days={30} />
      </Suspense>
    </div>
  );
}
