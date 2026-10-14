"use client";

import {
  DataTable,
  type DataTableColumn,
} from "@/app/_shared/components/data-table";
import type { AgentListRow } from "@/lib/queries/agent";
import { Check, X } from "lucide-react";
import { formatClientHost, formatFullName } from "@/lib/format";

export type AgentRow = AgentListRow;

const columns: DataTableColumn<AgentRow>[] = [
  {
    key: "name",
    header: "Agent",
    render: (agent) => (
      <div className="flex items-center gap-2">
        <span
          className={`w-2 h-2 rounded-full ${
            agent.revoked_at ? "bg-red-500" : "bg-emerald-500"
          }`}
        />
        <p className="text-sm">{agent.name}</p>
      </div>
    ),
  },
  {
    key: "key",
    header: "Key",
    // An OAuth agent's credentials are hourly access tokens nobody pastes
    // anywhere, so its prefix means nothing. Show who connected it instead.
    render: (agent) =>
      agent.client_id
        ? (
          <p className="text-sm text-fg">
            OAuth · <span className="text-fg/60">{formatClientHost(agent.client_id)}</span>
          </p>
        )
        : (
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
        {(agent.users &&
          formatFullName(agent.users.first_name, agent.users.last_name)) ||
          "Unknown"}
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
