"use client";

import {
  DataTable,
  type DataTableColumn,
} from "@/app/_shared/components/data-table";

export interface AgentRow {
  id: string;
  name: string;
  per_call_credit_limit: number | null;
  daily_credit_limit: number | null;
  revoked_at: string | null;
  agent_credentials: { display_prefix: string | null }[];
  users: { first_name: string; last_name: string };
}

const columns: DataTableColumn<AgentRow>[] = [
  {
    key: "name",
    header: "Agent",
    render: (agent) => <p className="text-sm">{agent.name}</p>,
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
  {
    key: "status",
    header: "",
    width: "auto",
    align: "right",
    render: (agent) =>
      agent.revoked_at
        ? (
          <span className="rounded bg-fg/8 px-2 py-1 text-xs">
            Revoked
          </span>
        )
        : null,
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
