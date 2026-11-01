import { Badge, type BadgeTone } from "@/app/_shared/components/badge";
import {
  StatusIndicator,
  type StatusTone,
} from "@/app/_shared/components/status-indicator";
import type {
  TransactionRow,
  TransactionStatus,
} from "@/lib/queries/transactions";

// "Failed" on a money row is the one label here that can be read backwards.
// It does not mean the user was charged and something went wrong; it means the
// call failed and the credits that were held for it went back. The label says
// released and the tooltip spells it out, because a user who reads this as a
// charge will go looking for a refund that was already made.

const STATUS_STYLES: Record<
  TransactionStatus,
  { label: string; tone: BadgeTone; title: string }
> = {
  hold: {
    label: "On hold",
    tone: "warning",
    title:
      "Reserved for a call in progress. It settles or is released when the call finishes.",
  },
  settled: {
    label: "Settled",
    tone: "positive",
    title: "Final. This amount has moved.",
  },
  failed: {
    label: "Failed · released",
    tone: "neutral",
    title:
      "The call failed, so the credits held for it were released back to your balance. You were not charged.",
  },
};

export function TransactionStatusBadge({
  status,
}: {
  status: TransactionStatus;
}) {
  const style = STATUS_STYLES[status];
  return (
    <Badge tone={style.tone} title={style.title}>
      {style.label}
    </Badge>
  );
}

export const TRANSACTION_STATUS_LABELS: Record<TransactionStatus, string> = {
  hold: "On hold",
  settled: "Settled",
  failed: "Failed (released)",
};

const INDICATOR_TONES: Record<TransactionStatus, StatusTone> = {
  hold: "warning",
  settled: "success",
  failed: "danger",
};

/**
 * The row's status square. A hold for a call that's still running says so,
 * and fills with the call's progress when the provider reports one.
 */
export function TransactionStatusIndicator({ row }: { row: TransactionRow }) {
  const running = row.invocation?.status === "processing";
  const progress = running ? row.invocation?.progress_percent ?? null : null;
  const label = !running
    ? TRANSACTION_STATUS_LABELS[row.status]
    : progress === null
    ? "Running"
    : `Running (${progress}% done)`;

  return (
    <StatusIndicator
      tone={INDICATOR_TONES[row.status]}
      label={label}
      progressPercent={progress}
    />
  );
}
