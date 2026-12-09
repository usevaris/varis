"use client";

import type { ReactNode } from "react";
import {
  CopyableText,
  MetadataItem,
} from "@/app/_shared/components/metadata-item";
import { SidePanel } from "@/app/_shared/components/side-panel";
import { Skeleton } from "@/app/_shared/components/skeleton";
import { TransactionStatusBadge } from "@/app/_shared/components/transaction-status";
import { InvocationStatusCell } from "@/app/_shared/components/invocation-status";
import { DateTime } from "@/app/_shared/components/date-time";
import { formatCredits, formatSignedCredits } from "@/lib/money";
import {
  grantReasonLabel,
  TRANSACTION_TYPE_LABELS,
  transactionDescription,
  transactionDetailQuery,
  type TransactionRow,
  type TransactionType,
} from "@/lib/queries/transactions";

// One ledger row in a SidePanel, same two-column grid as the invocation panel
// so the two read as one family.
//
// A service call, a skill purchase, an earning, and a payout each show gross,
// fee, and net, so any row reconciles on its own: what the buyer paid, Varis's
// fee, and what the provider received, or what a payout took, its fee, and
// what Stripe sent. A reversal shows why it happened and links to the row it undoes: a
// refund that does not point at the charge is just another unexplained line.

function SectionHeading({ children }: { children: ReactNode }) {
  return (
    <h3 className="mb-5 pr-10 mt-3 text-base font-medium text-fg">
      {children}
    </h3>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <SectionHeading>{title}</SectionHeading>
      <div className="grid grid-cols-2 gap-x-6 gap-y-6">{children}</div>
    </section>
  );
}

function Copyable({ value }: { value: string | null | undefined }) {
  return value ? <CopyableText value={value} /> : <>—</>;
}

// What each amount means depends on the row the money moved on: a reversal
// reads like the row it reverses. Net is never stored; it is gross less fee.
const BREAKDOWN_LABELS: Partial<
  Record<TransactionType, { gross: string; fee: string; net: string }>
> = {
  invocation: { gross: "You paid", fee: "Varis fee", net: "Provider received" },
  earning: { gross: "Service price", fee: "Platform fee", net: "You received" },
  skill_charge: { gross: "You paid", fee: "Varis fee", net: "Skill price" },
  skill_earning: { gross: "Skill price", fee: "Platform fee", net: "You received" },
  payout: { gross: "Earnings paid out", fee: "Payout fee", net: "Transferred" },
};

function AmountBreakdown({ row }: { row: TransactionRow }) {
  if (row.gross_credits === null || row.fee_credits === null) return null;

  const reversed = row.transaction_type === "reversal";
  const labels =
    BREAKDOWN_LABELS[row.parent?.transaction_type ?? row.transaction_type];
  if (!labels) return null;

  return (
    <Section title={reversed ? "Reversed breakdown" : "Breakdown"}>
      <MetadataItem label={labels.gross}>
        {formatCredits(row.gross_credits)}
      </MetadataItem>
      <MetadataItem label={labels.fee}>
        {formatCredits(row.fee_credits)}
      </MetadataItem>
      <MetadataItem label={labels.net}>
        {formatCredits(row.gross_credits - row.fee_credits)}
      </MetadataItem>
    </Section>
  );
}

function TransactionDetails({
  row,
  onOpenTransaction,
}: {
  row: TransactionRow;
  onOpenTransaction: (transactionId: string) => void;
}) {
  return (
    <div className="flex flex-col gap-10">
      <Section title="Transaction">
        <MetadataItem label="Transaction ID">
          <Copyable value={row.id} />
        </MetadataItem>
        <MetadataItem label="Type">
          {TRANSACTION_TYPE_LABELS[row.transaction_type]}
        </MetadataItem>
        <MetadataItem label="Description">
          {transactionDescription(row)}
        </MetadataItem>
        <MetadataItem label="Amount">
          <span
            className={row.status === "failed"
              ? "text-fg/40 line-through"
              : row.credits > 0
              ? "text-fg"
              : undefined}
          >
            {formatSignedCredits(row.credits)}
          </span>
        </MetadataItem>
        <MetadataItem label="Status">
          <TransactionStatusBadge status={row.status} />
        </MetadataItem>
        <MetadataItem label="Created">
          <DateTime value={row.created_at} />
        </MetadataItem>
        <MetadataItem label="Held">
          <DateTime value={row.held_at} />
        </MetadataItem>
        <MetadataItem label="Completed">
          <DateTime value={row.completed_at} />
        </MetadataItem>
      </Section>

      <AmountBreakdown row={row} />

      {row.transaction_type === "grant" && (
        <Section title="Grant">
          <MetadataItem label="Earned by">
            {grantReasonLabel(row.grant_reason)}
          </MetadataItem>
        </Section>
      )}

      {row.transaction_type === "reversal" && (
        <Section title="Reversal">
          <MetadataItem label="Reason">
            {row.reversal_reason ?? "—"}
          </MetadataItem>
          <MetadataItem label="Reverses">
            {row.parent
              ? (
                <button
                  type="button"
                  onClick={() => onOpenTransaction(row.parent!.id)}
                  className="cursor-pointer text-left underline underline-offset-2 hover:text-fg/70"
                >
                  {TRANSACTION_TYPE_LABELS[row.parent.transaction_type]}
                  {" · "}
                  {row.parent.id}
                </button>
              )
              : "—"}
          </MetadataItem>
        </Section>
      )}

      {row.skill && (
        <Section title="Skill">
          <MetadataItem label="Skill">
            {row.skill.handle ?? row.skill.name}
          </MetadataItem>
          <MetadataItem label="Version">
            {row.skill.versionNumber}
          </MetadataItem>
        </Section>
      )}

      {row.invocation_id && (
        <Section title="Call">
          <MetadataItem label="Invocation ID">
            <Copyable value={row.invocation_id} />
          </MetadataItem>
          <MetadataItem label="Call status">
            {row.invocation
              ? (
                <InvocationStatusCell
                  status={row.invocation.status}
                  progressPercent={row.invocation.progress_percent}
                />
              )
              : "—"}
          </MetadataItem>
          <MetadataItem label="Service">
            {
              /* Null when the service is no longer published and the viewer
                does not own it — RLS hides the row, not just the name. */
            }
            {row.invocation?.service?.name ?? "No longer available"}
          </MetadataItem>
        </Section>
      )}
    </div>
  );
}

function DetailsSkeleton() {
  return (
    <div className="flex flex-col gap-10">
      {[8, 3].map((rows, i) => (
        <div key={i} className="flex flex-col gap-5">
          <Skeleton className="h-5 w-24" />
          <div className="grid grid-cols-2 gap-x-6 gap-y-6">
            {Array.from(
              { length: rows },
              (_, j) => (
                <div key={j} className="flex flex-col gap-1.5">
                  <Skeleton className="h-2.5 w-16" />
                  <Skeleton className="h-4 w-28" />
                </div>
              ),
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

export function TransactionPanel({
  transactionId,
  open,
  onClose,
  onOpenTransaction,
}: {
  transactionId: string | null;
  open: boolean;
  onClose: () => void;
  onOpenTransaction: (transactionId: string) => void;
}) {
  const { data, isPending, isError } = transactionDetailQuery(transactionId);

  let body: ReactNode;
  if (isError) {
    body = (
      <p className="text-sm text-danger">Could not load this transaction.</p>
    );
  } else if (isPending || !data) {
    body = <DetailsSkeleton />;
  } else {
    body = (
      <TransactionDetails row={data} onOpenTransaction={onOpenTransaction} />
    );
  }

  return (
    <SidePanel open={open} onClose={onClose} label="Transaction details">
      {body}
    </SidePanel>
  );
}
