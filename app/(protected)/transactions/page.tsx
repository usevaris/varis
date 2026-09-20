import { Suspense } from "react";
import { Skeleton } from "@/app/_shared/components/skeleton";
import { TransactionsView } from "./_components/transactions-view";

// The view reads its filters from the URL, which makes it a client hook
// (useSearchParams) and forces the tree below it to render on the client. The
// Suspense boundary keeps that confined to the table, so the page shell around
// it still prerenders.
export default function TransactionsPage() {
  return (
    <div className="px-6 h-full overflow-y-auto flex flex-col">
      <div className="py-3 flex items-center justify-between">
        <h1 className="text-xl font-semibold">Transactions</h1>
      </div>

      <Suspense fallback={<TransactionsSkeleton />}>
        <TransactionsView />
      </Suspense>
    </div>
  );
}

function TransactionsSkeleton() {
  return (
    <div className="flex flex-col gap-2">
      <Skeleton className="h-8 w-64 rounded-full" />
      {Array.from({ length: 8 }, (_, i) => (
        <Skeleton key={i} className="h-10 w-full rounded-lg" />
      ))}
    </div>
  );
}
