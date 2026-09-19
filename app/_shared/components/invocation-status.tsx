import type { InvocationStatus } from "@/lib/queries/invocations";

const STATUS_STYLES: Record<InvocationStatus, { dot: string; label: string }> =
  {
    processing: { dot: "bg-amber-500", label: "Processing" },
    success: { dot: "bg-emerald-500", label: "Success" },
    failed: { dot: "bg-red-500", label: "Failed" },
  };

export function InvocationStatusCell({ status }: { status: InvocationStatus }) {
  const style = STATUS_STYLES[status];
  return (
    <div className="flex items-center gap-2">
      <span className={`h-2 w-2 shrink-0 rounded-full ${style.dot}`} />
      <p className="text-sm">{style.label}</p>
    </div>
  );
}
