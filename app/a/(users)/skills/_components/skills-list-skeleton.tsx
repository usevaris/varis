import { Skeleton } from "@/app/_shared/components/skeleton";

export function SkillsListSkeleton() {
  return (
    <div className="flex flex-col gap-3">
      <Skeleton className="h-24 w-full" />
      {Array.from(
        { length: 5 },
        (_, i) => <Skeleton key={i} className="h-10 w-full" />,
      )}
    </div>
  );
}
