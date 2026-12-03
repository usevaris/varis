"use client";

import { useState } from "react";
import type { DataTableColumn } from "@/app/_shared/components/data-table";
import { InvocationStatusCell } from "@/app/_shared/components/invocation-status";
import { RequestsTable } from "@/app/_shared/components/requests-table";
import { DateTime } from "@/app/_shared/components/date-time";
import {
  type ServiceRequestRow,
  serviceRequestsQuery,
} from "@/lib/queries/services";
import { creditToUsd } from "@/lib/money";

const columns: DataTableColumn<ServiceRequestRow>[] = [
  {
    key: "id",
    header: "ID",
    width: "1.4fr",
    render: (row) => <p className="text-sm">{row.id}</p>,
  },
  {
    key: "price",
    header: "Price (USD)",
    width: "0.7fr",
    render: (row) => (
      <p className="text-sm text-fg/90">
        {creditToUsd(row.price_credits)}
      </p>
    ),
  },
  {
    key: "status",
    header: "Status",
    width: "0.8fr",
    render: (row) => (
      <InvocationStatusCell
        status={row.status}
        progressPercent={row.progress_percent}
      />
    ),
  },
  {
    key: "code",
    header: "Code",
    width: "0.5fr",
    render: (row) => (
      <p className="text-sm text-fg/90">{row.provider_status_code ?? "—"}</p>
    ),
  },
  {
    key: "started",
    header: "Started",
    render: (row) => (
      <p className="text-sm text-fg/90">
        <DateTime value={row.provider_started_at} />
      </p>
    ),
  },
  {
    key: "completed",
    header: "Completed",
    render: (row) => (
      <p className="text-sm text-fg/90">
        <DateTime value={row.provider_completed_at} />
      </p>
    ),
  },
];

export function ServiceRequests({ serviceId }: { serviceId: string }) {
  const [page, setPage] = useState(0);
  const query = serviceRequestsQuery(serviceId, page);

  return (
    <RequestsTable
      query={query}
      columns={columns}
      page={page}
      onPageChange={setPage}
      emptyState={
        <p className="text-sm text-fg/60">
          No requests made against this service yet.
        </p>
      }
    />
  );
}
