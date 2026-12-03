"use client";

import { NoteCard } from "@/app/_shared/components/note-card";
import { useState } from "react";
import type { DataTableColumn } from "@/app/_shared/components/data-table";
import { InvocationStatusCell } from "@/app/_shared/components/invocation-status";
import { RequestsTable } from "@/app/_shared/components/requests-table";
import { DateTime } from "@/app/_shared/components/date-time";
import { type AgentRequestRow, agentRequestsQuery } from "@/lib/queries/agent";
import { creditToUsd } from "@/lib/money";

const columns: DataTableColumn<AgentRequestRow>[] = [
  {
    key: "id",
    header: "ID",
    width: "1.4fr",
    render: (row) => <p className="text-sm">{row.id}</p>,
  },
  {
    key: "service",
    header: "Service",
    render: (row) => <p className="text-sm">{row.service?.name ?? "—"}</p>,
  },
  {
    key: "provider",
    header: "Provider",
    render: (row) => (
      <p className="text-sm text-fg">{row.provider?.name ?? "—"}</p>
    ),
  },
  {
    key: "charged",
    header: "Charged (USD)",
    width: "0.7fr",
    // What the owner paid, fee included. A failed call's hold was released,
    // so it charged nothing.
    render: (row) => (
      <p className="text-sm text-fg/90">
        {creditToUsd(
          row.charge && row.charge.status !== "failed"
            ? -row.charge.credits
            : 0,
        )}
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
    key: "created",
    header: "Date",
    render: (row) => (
      <p className="text-sm text-fg/90">
        <DateTime value={row.created_at} />
      </p>
    ),
  },
];

export function AgentInvocations({
  agentId,
  agentName,
}: {
  agentId: string;
  agentName: string;
}) {
  const [page, setPage] = useState(0);
  const query = agentRequestsQuery(agentId, page);

  return (
    <RequestsTable
      query={query}
      columns={columns}
      page={page}
      onPageChange={setPage}
      emptyState={
        <div className="flex flex-col gap-2 justify-between min-h-[60vh]">
          <p className="text-sm text-fg/60">No requests made by this agent.</p>

          <NoteCard className="max-w-md w-full my-6 self-end">
            <p className="text-sm font-medium">About Requests</p>
            <p className="text-xs text-fg/70">
              Your agents find services on Varis and interact with these
              services to complete tasks for you. These interactions are called
              Requests.
            </p>
            <p className="text-xs text-fg/70">
              You can track all the requests made by {agentName}{" "}
              here. For now, this agent has made no request.
            </p>
          </NoteCard>
        </div>
      }
    />
  );
}
