import type { InvocationStatus } from "@/lib/queries/invocations";

const STATUS_STYLES: Record<InvocationStatus, { dot: string; label: string }> =
  {
    processing: { dot: "bg-warning", label: "Processing" },
    success: { dot: "bg-success", label: "Success" },
    failed: { dot: "bg-danger", label: "Failed" },
  };

export function InvocationStatusCell({ status }: { status: InvocationStatus }) {
  const style = STATUS_STYLES[status];
  return (
    <div className="flex items-center gap-2">
      <span className={`h-2 w-2 shrink-0 ${style.dot}`} />
      <p className="text-sm">{style.label}</p>
    </div>
  );
}
