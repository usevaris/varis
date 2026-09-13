export function Skeleton({ className }: { className?: string }) {
  return <div className={`animate-pulse rounded bg-fg/7 ${className ?? ""}`} />;
}
