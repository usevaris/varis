import { Skeleton } from "@/app/_shared/components/skeleton";

export function DeveloperKeysListSkeleton() {
  return (
    <div className="mt-4 flex flex-col gap-2">
      {Array.from({ length: 3 }).map((_, i) => (
        <Skeleton key={i} className="h-12 w-full rounded-lg" />
      ))}
    </div>
  );
}
