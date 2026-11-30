"use client";

import { Suspense } from "react";
import { Skeleton } from "@/app/_shared/components/skeleton";
import { Button } from "@/app/_shared/components/button";
import { useRouter } from "next/navigation";

// The view reads its filters from the URL, which makes it a client hook
// (useSearchParams) and forces the tree below it to render on the client. The
// Suspense boundary keeps that confined to the table, so the page shell around
// it still prerenders.
export default function SkillsPage() {
  const router = useRouter();
  return (
    <Suspense fallback={<TransactionsSkeleton />}>
      <div className="w-full h-full flex flex-col items-center gap-10 justify-center">
        <div className="w-full max-w-sm">
          <p className="text-center text-xl font-semibold text-fg">
            Skills are coming soon!
          </p>
          <p className="text-center mt-3 text-sm text-fg/80">
            Connect Varis to your skills repository on GitHub, every push to
            main send updates directly to dependent agents over the air, and you
            get paid.
          </p>
        </div>
        <Button
          variant="secondary"
          className="px-10"
          onClick={router.back}
        >
          Go back
        </Button>
      </div>
    </Suspense>
  );
}

function TransactionsSkeleton() {
  return (
    <div className="px-6 h-full flex flex-col gap-3">
      <div className="pt-3 pb-1 sticky top-0 bg-bg flex items-center justify-between">
        <h1 className="text-xl font-medium">Transactions</h1>
      </div>
      <Skeleton className="h-6 w-64" />
      {Array.from(
        { length: 8 },
        (_, i) => <Skeleton key={i} className="h-10 w-full" />,
      )}
    </div>
  );
}
