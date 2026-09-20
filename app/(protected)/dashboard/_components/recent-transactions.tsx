"use client";

import Link from "next/link";
import { Skeleton } from "@/app/_shared/components/skeleton";
import { TransactionStatusBadge } from "@/app/_shared/components/transaction-status";
import { formatDateTime } from "@/lib/format";
import { formatSignedCredits } from "@/lib/money";
import {
  recentTransactionsQuery,
  type TransactionRow,
  transactionDescription,
} from "@/lib/queries/transactions";
import { Section, SectionError } from "./stat-card";

const RECENT_COUNT = 5;

// Deliberately not a DataTable: five rows with no header, no sort and no
// pagination read better as a list, and the full table is one click away.

export function RecentTransactions() {
  const { data, isPending, isError } = recentTransactionsQuery(RECENT_COUNT);

  return (
    <Section title="Recent activity">
      <div className="rounded-2xl border border-fg/8">
        {isError
          ? (
            <div className="p-4">
              <SectionError>Could not load recent transactions.</SectionError>
            </div>
          )
          : isPending
          ? (
            <div className="flex flex-col gap-2 p-4">
              {Array.from({ length: RECENT_COUNT }, (_, i) => (
                <Skeleton key={i} className="h-8 w-full rounded-lg" />
              ))}
            </div>
          )
          : data.length === 0
          ? (
            <p className="p-4 text-sm text-fg/60">
              Nothing yet. Calls your agents make and money you earn will show
              up here.
            </p>
          )
          : (
            <div className="divide-y divide-fg/5">
              {data.map((row) => <RecentRow key={row.id} row={row} />)}
            </div>
          )}
      </div>

      <Link
        href="/transactions"
        className="self-start text-xs text-fg/60 underline underline-offset-2 hover:text-fg"
      >
        View all transactions
      </Link>
    </Section>
  );
}

function RecentRow({ row }: { row: TransactionRow }) {
  return (
    <Link
      href={`/transactions?tx=${row.id}`}
      className="flex items-center gap-4 px-4 py-3 transition-colors hover:bg-fg/5"
    >
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm">{transactionDescription(row)}</p>
        <p className="text-xs text-fg/60">{formatDateTime(row.created_at)}</p>
      </div>
      <TransactionStatusBadge status={row.status} />
      <p
        className={`w-24 shrink-0 text-right text-sm tabular-nums ${
          row.credits > 0 ? "text-emerald-600 dark:text-emerald-400" : "text-fg"
        }`}
      >
        {formatSignedCredits(row.credits)}
      </p>
    </Link>
  );
}
