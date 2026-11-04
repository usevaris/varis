import type { InvocationStatus } from "@/lib/queries/invocations";

const STATUS_STYLES: Record<InvocationStatus, { dot: string; label: string }> =
  {
    processing: { dot: "bg-warning", label: "Running" },
    success: { dot: "bg-success", label: "Success" },
    failed: { dot: "bg-danger", label: "Failed" },
  };

/** A running call shows the provider's progress when it reports one. */
export function InvocationStatusCell({
  status,
  progressPercent = null,
}: {
  status: InvocationStatus;
  progressPercent?: number | null;
}) {
  const style = STATUS_STYLES[status];
  const progress = status === "processing" && progressPercent !== null
    ? ` (${progressPercent}%)`
    : "";
  return (
    <div className="flex items-center gap-2">
      <span className={`h-2 w-2 shrink-0 ${style.dot}`} />
      <p className="text-sm">{style.label}{progress}</p>
    </div>
  );
}
