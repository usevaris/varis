import { Skeleton } from "@/app/_shared/components/skeleton";
import { StatCardSkeleton } from "@/app/(protected)/dashboard/_components/stat-card";

// Suspense fallbacks shared by every admin tab.

export function CardsSkeleton({ count }: { count: number }) {
  return (
    <div className="flex flex-col gap-3">
      <Skeleton className="h-4 w-28" />
      <div className="grid gap-3 sm:grid-cols-3">
        <StatCardSkeleton count={count} />
      </div>
    </div>
  );
}

export function TableSkeleton() {
  return (
    <div className="flex flex-col gap-3">
      <Skeleton className="h-4 w-28" />
      <Skeleton className="h-48 w-full" />
    </div>
  );
}
