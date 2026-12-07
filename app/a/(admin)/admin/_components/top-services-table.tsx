"use client";

import { Badge } from "@/app/_shared/components/badge";
import {
  DataTable,
  type DataTableColumn,
} from "@/app/_shared/components/data-table";
import type { TopService } from "@/lib/admin/queries";
import { formatCredits } from "@/lib/money";

// A client component because DataTable's render props are functions, which
// can't cross from a server component. The server panel passes plain rows.

const COLUMNS: DataTableColumn<TopService>[] = [
  {
    key: "service",
    header: "Service",
    width: "2fr",
    render: (row) => (
      <span className="flex min-w-0 items-center gap-2">
        <span className="min-w-0 truncate">{row.name}</span>
        {row.is_admin_owned && <Badge>Yours</Badge>}
        {row.status !== "published" && (
          <Badge tone="warning">{row.status}</Badge>
        )}
      </span>
    ),
  },
  {
    key: "owner",
    header: "Owner",
    width: "1.5fr",
    render: (row) => <span className="text-fg/70">{row.owner_name}</span>,
  },
  {
    key: "calls",
    header: "Calls",
    align: "right",
    render: (row) => <span className="tabular-nums">{row.calls}</span>,
  },
  {
    key: "success",
    header: "Success",
    align: "right",
    render: (row) => <span className="tabular-nums">{row.success}</span>,
  },
  {
    key: "failed",
    header: "Failed",
    align: "right",
    render: (row) => <span className="tabular-nums">{row.failed}</span>,
  },
  {
    key: "consumers",
    header: "Consumers",
    align: "right",
    render: (row) => (
      <span className="tabular-nums">{row.distinct_consumers}</span>
    ),
  },
  {
    key: "spend",
    header: "Spend",
    align: "right",
    render: (row) => (
      <span className="tabular-nums">{formatCredits(row.spend_credits)}</span>
    ),
  },
];

export function TopServicesTable({ rows }: { rows: TopService[] }) {
  return (
    <div className="overflow-x-auto">
      <DataTable
        className="min-w-[720px]"
        columns={COLUMNS}
        rows={rows}
        rowKey={(row) => row.service_id}
        divider
        emptyState={
          <p className="text-sm mt-10 text-fg/60">No calls in this window.</p>
        }
      />
    </div>
  );
}
