import { Suspense } from "react";
import { Skeleton } from "@/app/_shared/components/skeleton";
import { EarningsView } from "./_components/earnings-view";

// The view reads ?payouts= on return from Stripe, which makes it a client
// hook (useSearchParams). The Suspense boundary keeps that confined to the
// view, so the page shell around it still prerenders.
export default function EarningsPage() {
  return (
    <Suspense fallback={<EarningsSkeleton />}>
      <EarningsView />
    </Suspense>
  );
}

function EarningsSkeleton() {
  return (
    <div className="px-6 h-full flex flex-col gap-4">
      <div className="pt-3 pb-1">
        <h1 className="text-lg font-semibold">Earnings</h1>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Skeleton className="h-24 w-full rounded-2xl" />
        <Skeleton className="h-24 w-full rounded-2xl" />
      </div>
      <Skeleton className="h-40 w-full rounded-2xl" />
    </div>
  );
}
