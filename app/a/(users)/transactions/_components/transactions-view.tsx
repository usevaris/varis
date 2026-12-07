"use client";

import { StickyHeaderHeight } from "@/app/_shared/components/sticky-header-height";
import { NoteCard } from "@/app/_shared/components/note-card";
import { TransactionStatusIndicator } from "@/app/_shared/components/transaction-status";
import { type ReactNode, useCallback, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  DataTable,
  type DataTableColumn,
} from "@/app/_shared/components/data-table";
import { Skeleton } from "@/app/_shared/components/skeleton";
import { DateTime } from "@/app/_shared/components/date-time";
import { formatSignedCredits } from "@/lib/money";
import {
  TRANSACTION_TYPE_LABELS,
  type TransactionCursor,
  transactionDescription,
  type TransactionFilters,
  type TransactionRow,
  transactionsPageQuery,
} from "@/lib/queries/transactions";
import { TransactionPanel } from "./transaction-panel";
import {
  parseStatus,
  parseType,
  STATUS_PARAM,
  TransactionFiltersBar,
  TYPE_PARAM,
} from "./transaction-filters";

const TX_PARAM = "tx";

const columns: DataTableColumn<TransactionRow>[] = [
  {
    key: "created",
    header: "Date",
    width: "1fr",
    render: (row) => (
      <p className="text-sm flex items-center text-fg">
        <span className="mr-2 flex">
          <TransactionStatusIndicator row={row} />
        </span>{" "}
        <DateTime value={row.created_at} />
      </p>
    ),
  },
  {
    key: "type",
    header: "Type",
    width: "0.8fr",
    render: (row) => (
      <p className="text-sm text-fg">
        {TRANSACTION_TYPE_LABELS[row.transaction_type]}
      </p>
    ),
  },
  {
    key: "description",
    header: "Description",
    width: "1.6fr",
    render: (row) => <p className="text-sm">{transactionDescription(row)}</p>,
  },
  {
    key: "amount",
    header: "Amount",
    width: "0.8fr",
    align: "right",
    render: (row) => (
      // Signed and coloured, so money in and money out are distinguishable
      // before the number is read. A failed row never moved the balance, so
      // its amount is struck through rather than read as a charge.
      <p
        className={`text-sm tabular-nums ${
          row.status === "failed" ? "text-fg/40 line-through" : "text-fg"
        }`}
      >
        {formatSignedCredits(row.credits)}
      </p>
    ),
  },
];

export function TransactionsView() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  const filters: TransactionFilters = {
    type: parseType(searchParams.get(TYPE_PARAM)),
    status: parseStatus(searchParams.get(STATUS_PARAM)),
  };
  const openTransactionId = searchParams.get(TX_PARAM);

  // One cursor per page turned, so Previous is a pop rather than a second
  // query. Page number is the stack depth.
  const [cursors, setCursors] = useState<TransactionCursor[]>([]);

  // Filters changing invalidates every cursor: they point into a differently
  // filtered sequence. Derived during render rather than in an effect, so the
  // first query after a filter change already starts from the top.
  const filterKey = `${filters.type ?? ""}|${filters.status ?? ""}`;
  const [prevFilterKey, setPrevFilterKey] = useState(filterKey);
  if (filterKey !== prevFilterKey) {
    setPrevFilterKey(filterKey);
    setCursors([]);
  }

  // Safe to read straight off: the reset above is a render-phase update, so
  // React re-renders with the emptied stack before any of this commits.
  const cursor = cursors.length > 0 ? cursors[cursors.length - 1] : null;
  const { data, isPending, isError, error, isPlaceholderData } =
    transactionsPageQuery(
      filters,
      cursor,
    );

  const setParams = useCallback(
    (next: Record<string, string | null>) => {
      const params = new URLSearchParams(searchParams.toString());
      for (const [key, value] of Object.entries(next)) {
        if (value === null) params.delete(key);
        else params.set(key, value);
      }
      const query = params.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, {
        scroll: false,
      });
    },
    [pathname, router, searchParams],
  );

  const openTransaction = useCallback(
    (transactionId: string) => setParams({ [TX_PARAM]: transactionId }),
    [setParams],
  );

  function handleFiltersChange(next: TransactionFilters) {
    setParams({
      [TYPE_PARAM]: next.type,
      [STATUS_PARAM]: next.status,
      // A row open from the old filter set is not necessarily in the new one.
      [TX_PARAM]: null,
    });
  }

  let body: ReactNode;
  if (isError) {
    body = (
      <p className="text-sm text-danger">
        Could not load transactions: {error.message}
      </p>
    );
  } else if (isPending) {
    body = (
      <div className="mt-4 flex flex-col gap-2">
        {Array.from(
          { length: 8 },
          (_, i) => <Skeleton key={i} className="h-10 w-full" />,
        )}
      </div>
    );
  } else if (data.rows.length === 0) {
    body = cursors.length === 0 && !filters.type && !filters.status
      ? <EmptyState />
      : <NoMatchesState />;
  } else {
    body = (
      <>
        <DataTable
          className={`mt-4 ${isPlaceholderData ? "opacity-60" : ""}`}
          columns={columns}
          rows={data.rows}
          rowKey={(row) => row.id}
          onRowClick={(row) => openTransaction(row.id)}
          divider
        />
        <div className="flex items-center justify-end gap-2 py-3 text-xs text-fg/60">
          <span>Page {cursors.length + 1}</span>
          <button
            type="button"
            aria-label="Previous page"
            disabled={cursors.length === 0 || isPlaceholderData}
            onClick={() => setCursors((prev) => prev.slice(0, -1))}
            className="p-1.5 hover:bg-fg/5 cursor-pointer disabled:pointer-events-none disabled:opacity-40"
          >
            <ChevronLeft size={16} />
          </button>
          <button
            type="button"
            aria-label="Next page"
            disabled={!data.hasNextPage || isPlaceholderData}
            onClick={() =>
              setCursors((prev) =>
                data.nextCursor ? [...prev, data.nextCursor] : prev
              )}
            className="p-1.5 hover:bg-fg/5 cursor-pointer disabled:pointer-events-none disabled:opacity-40"
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </>
    );
  }

  return (
    <div className="px-6 pb-16 h-full overflow-y-auto flex flex-col">
      <div className="pt-3 pb-1 sticky top-0 z-30 bg-bg flex items-center justify-between">
        <StickyHeaderHeight />
        <h1 className="text-xl font-medium">Transactions</h1>
        <TransactionFiltersBar
          filters={filters}
          onChange={handleFiltersChange}
        />
      </div>
      {body}
      <TransactionPanel
        transactionId={openTransactionId}
        open={openTransactionId !== null}
        onClose={() => setParams({ [TX_PARAM]: null })}
        onOpenTransaction={openTransaction}
      />
    </div>
  );
}

function EmptyState() {
  return (
    <div className="h-full w-full mt-8 flex flex-col gap-2 justify-between">
      <p className="text-sm text-fg/70">No transactions yet.</p>
      <NoteCard className="max-w-md w-full mb-6 self-end">
        <p className="text-sm font-medium">About Transactions</p>
        <p className="text-xs text-fg/70">
          A transactions is recorded every time your agents invoke paid
          services, you earn from published services, and you receive a grant.
        </p>
        <p className="text-xs text-fg/70">
          Let your agents invoke services, or publish a service of your own, to
          start completing transactions.
        </p>
      </NoteCard>
    </div>
  );
}

function NoMatchesState() {
  return (
    <p className="mt-8 text-sm text-fg/70">
      No transactions match these filters.
    </p>
  );
}
