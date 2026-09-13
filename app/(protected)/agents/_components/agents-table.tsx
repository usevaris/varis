"use client";

import {
  DataTable,
  type DataTableColumn,
} from "@/app/_shared/components/data-table";
import type { AgentListRow } from "@/lib/queries/agent";
import { Check, X } from "lucide-react";

export type AgentRow = AgentListRow;

const columns: DataTableColumn<AgentRow>[] = [
  {
    key: "name",
    header: "Agent",
    render: (agent) => (
      <p className="text-sm">
        {agent.name}{"  "}
        <span className="ml-1">
          {agent.revoked_at
            ? <X className="inline text-red-400" size={14} />
            : <Check className="inline text-emerald-500" size={14} />}
        </span>
      </p>
    ),
  },
  {
    key: "key",
    header: "Key",
    render: (agent) => (
      <p className="text-sm text-fg">
        {agent.agent_credentials[0]?.display_prefix ?? "no key"}…
      </p>
    ),
  },
  {
    key: "added-by",
    header: "Added by",
    align: "left",
    render: (agent) => (
      <p className="text-sm text-fg">
        {agent.users === null
          ? "Unknown"
          : `${agent.users.first_name} ${agent.users.last_name}`}
      </p>
    ),
  },
  {
    key: "per-request",
    header: "Per Request",
    align: "left",
    render: (agent) => (
      <div className="text-sm text-fg">
        <p>
          {agent.per_call_credit_limit === null
            ? "Unlimited"
            : `${agent.per_call_credit_limit.toLocaleString()} credits`}
        </p>
      </div>
    ),
  },
  {
    key: "daily",
    header: "Daily Limit",
    align: "left",
    render: (agent) => (
      <div className="text-sm text-fg">
        <p>
          {agent.daily_credit_limit === null
            ? "Unlimited"
            : `${agent.daily_credit_limit.toLocaleString()} credits`}
        </p>
      </div>
    ),
  },
];

export function AgentsTable({ agents }: { agents: AgentRow[] }) {
  return (
    <DataTable
      className="mt-4"
      columns={columns}
      rows={agents}
      rowKey={(agent) => agent.id}
      href={(agent) => `/agents/${agent.id}`}
    />
  );
}
