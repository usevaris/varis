import { Skeleton } from "@/app/_shared/components/skeleton";

export function AgentDetailSkeleton() {
  return (
    <div className="px-6 h-full flex flex-col">
      <div className="py-3 flex items-center justify-between gap-4">
        <Skeleton className="h-7 w-48" />
        <Skeleton className="h-9 w-9 rounded-full" />
      </div>

      <div className="flex flex-wrap gap-x-8 gap-y-4 py-4 border-y border-fg/8">
        {Array.from({ length: 10 }).map((_, i) => (
          <div key={i} className="flex flex-col gap-1.5">
            <Skeleton className="h-3 w-16" />
            <Skeleton className="h-4 w-24" />
          </div>
        ))}
      </div>

      <div className="flex-1 flex flex-col py-4 min-h-0">
        <Skeleton className="h-4 w-20 mb-3" />
        <div className="flex-1  space-y-2 w-full rounded-2xl p-3 border border-fg/8">
          {Array.from({ length: 8 }).map((_, index) => (
            <div key={index} className="flex h-fit justify-between py-2 mr-24">
              <Skeleton className="w-36 h-3 rounded-sm" />
              <Skeleton className="w-36 h-3 rounded-sm" />
              <Skeleton className="w-36 h-3 rounded-sm" />
              <Skeleton className="w-36 h-3 rounded-sm" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
