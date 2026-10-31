"use client";

import Link from "next/link";
import { Skeleton } from "@/app/_shared/components/skeleton";
import { TransactionStatusBadge } from "@/app/_shared/components/transaction-status";
import { formatDateTime } from "@/lib/format";
import { formatSignedCredits } from "@/lib/money";
import {
  recentTransactionsQuery,
  transactionDescription,
  type TransactionRow,
} from "@/lib/queries/transactions";
import { Section, SectionError } from "./stat-card";
import { Button } from "@/app/_shared/components/button";

const RECENT_COUNT = 5;

// Deliberately not a DataTable: five rows with no header, no sort and no
// pagination read better as a list, and the full table is one click away.

export function RecentTransactions() {
  const { data, isPending, isError } = recentTransactionsQuery(RECENT_COUNT);

  return (
    <Section title="Recent activity">
      <div className="overflow-hidden border border-fg/8">
        {isError
          ? (
            <div className="p-4">
              <SectionError>Could not load recent transactions.</SectionError>
            </div>
          )
          : isPending
          ? (
            <div className="flex flex-col gap-2 p-4">
              {Array.from(
                { length: RECENT_COUNT },
                (_, i) => (
                  <Skeleton
                    key={i}
                    className="h-8 w-full"
                  />
                ),
              )}
            </div>
          )
          : data.length === 0
          ? (
            <p className="p-4 text-xs text-fg/60">
              Nothing yet. Calls your agents make and money you earn will show
              up here.
            </p>
          )
          : (
            <div className="divide-y divide-fg/5 overflow-hidden">
              {data.map((row) => <RecentRow key={row.id} row={row} />)}
            </div>
          )}
      </div>

      <Button
        href="/transactions"
        variant="ghost"
        className="self-start py-1.5!"
      >
        View all transactions
      </Button>
    </Section>
  );
}

function RecentRow({ row }: { row: TransactionRow }) {
  return (
    <Link
      href={`/transactions?tx=${row.id}`}
      className="flex items-center gap-2 px-4 py-3 transition-colors hover:bg-fg/5"
    >
      <span
        className={`w-2 h-2 ${
          row.status === "hold"
            ? "bg-warning"
            : row.status === "settled"
            ? "bg-success"
            : "bg-danger"
        }`}
      />
      <p className="min-w-0 flex-1">
        <span className="truncate text-sm">{transactionDescription(row)}</span>
        <span className="text-sm ml-3 text-fg/60">
          {formatDateTime(row.created_at)}
        </span>
      </p>
      {/* <TransactionStatusBadge status={row.status} /> */}
      <p
        className={`w-24 shrink-0 text-right text-sm tabular-nums ${
          row.status === "failed" ? "text-fg/40 line-through" : "text-fg"
        }`}
      >
        {formatSignedCredits(row.credits)}
      </p>
    </Link>
  );
}
