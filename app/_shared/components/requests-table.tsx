"use client";

import type { ReactNode } from "react";
import type { UseQueryResult } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  DataTable,
  type DataTableColumn,
} from "@/app/_shared/components/data-table";
import { Skeleton } from "@/app/_shared/components/skeleton";
import { InvocationPanel } from "@/app/_shared/components/invocation-panel";
import { useSidePanel } from "@/app/_shared/components/side-panel";
import type { RequestsPage } from "@/lib/queries/invocations";

// The Requests section shared by the agent and service pages: one paginated
// DataTable over invocations, with its loading, error, and empty states.
// Clicking a row opens the invocation in a side panel rather than navigating,
// so the page underneath keeps its sidebar focus and back history.

export function RequestsTable<T extends { id: string }>({
  query,
  columns,
  page,
  onPageChange,
  emptyState,
}: {
  query: UseQueryResult<RequestsPage<T>>;
  columns: DataTableColumn<T>[];
  page: number;
  onPageChange: (page: number) => void;
  emptyState: ReactNode;
}) {
  const { data, isPending, isError, isPlaceholderData } = query;
  const panel = useSidePanel<string>();

  let body: ReactNode;
  if (isPending) {
    body = (
      <div className="flex flex-col gap-2">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-9 w-full" />
        ))}
      </div>
    );
  } else if (isError) {
    body = <p className="text-sm text-red-600">Could not load requests.</p>;
  } else if (data.rows.length === 0 && page === 0) {
    body = emptyState;
  } else {
    body = (
      <>
        <DataTable
          columns={columns}
          rows={data.rows}
          rowKey={(row) => row.id}
          onRowClick={(row) => panel.show(row.id)}
          className={isPlaceholderData ? "opacity-60" : undefined}
        />
        {(page > 0 || data.hasNextPage) && (
          <div className="flex items-center justify-end gap-2 py-3 text-xs text-fg/60">
            <span>Page {page + 1}</span>
            <button
              type="button"
              aria-label="Previous page"
              disabled={page === 0 || isPlaceholderData}
              onClick={() => onPageChange(page - 1)}
              className="rounded-full p-1.5 hover:bg-fg/5 cursor-pointer disabled:pointer-events-none disabled:opacity-40"
            >
              <ChevronLeft size={16} />
            </button>
            <button
              type="button"
              aria-label="Next page"
              disabled={!data.hasNextPage || isPlaceholderData}
              onClick={() => onPageChange(page + 1)}
              className="rounded-full p-1.5 hover:bg-fg/5 cursor-pointer disabled:pointer-events-none disabled:opacity-40"
            >
              <ChevronRight size={16} />
            </button>
          </div>
        )}
      </>
    );
  }

  return (
    <div className="flex flex-col pt-4">
      <h2 className="text-sm font-semibold text-fg mb-3">Requests</h2>
      {body}
      <InvocationPanel
        invocationId={panel.value}
        open={panel.open}
        onClose={panel.close}
      />
    </div>
  );
}
