"use client";

import {
  DataTable,
  type DataTableColumn,
} from "@/app/_shared/components/data-table";
import type { RecentSignup } from "@/lib/admin/queries";
import { formatFullName } from "@/lib/format";
import { DateTime } from "@/app/_shared/components/date-time";
import { formatCredits } from "@/lib/money";

// A client component because DataTable's render props are functions, which
// can't cross from a server component. The server panel passes plain rows.

const COLUMNS: DataTableColumn<RecentSignup>[] = [
  {
    key: "user",
    header: "User",
    width: "2fr",
    render: (row) => {
      const name = formatFullName(row.first_name, row.last_name);
      return (
        <span className="flex min-w-0 flex-col">
          <span className="truncate">{name || row.email}</span>
          {name && (
            <span className="truncate text-xs text-fg/60">{row.email}</span>
          )}
        </span>
      );
    },
  },
  {
    key: "signed_up",
    header: "Signed up",
    width: "1.2fr",
    // The viewer's time zone, which the server can't know, so the text the
    // browser renders may differ from the server's.
    render: (row) => (
      <span suppressHydrationWarning className="text-fg/70">
        <DateTime value={row.created_at} />
      </span>
    ),
  },
  {
    key: "source",
    header: "Source",
    width: "1.5fr",
    render: (row) => <span className="text-fg/70">{signupSource(row)}</span>,
  },
  {
    key: "agents",
    header: "Agents",
    align: "right",
    render: (row) => <span className="tabular-nums">{row.active_agents}</span>,
  },
  {
    key: "services",
    header: "Services",
    align: "right",
    render: (row) => (
      <span className="tabular-nums">{row.published_services}</span>
    ),
  },
  {
    key: "spent",
    header: "Spent",
    align: "right",
    render: (row) => (
      <span className="tabular-nums">{formatCredits(row.spent_credits)}</span>
    ),
  },
  {
    key: "topped_up",
    header: "Topped up",
    align: "right",
    render: (row) => (
      <span className="tabular-nums">
        {formatCredits(row.topped_up_credits)}
      </span>
    ),
  },
];

/** The utm_ tags that brought the user, as source / medium / campaign. */
function signupSource(row: RecentSignup): string {
  const parts = [
    row.signup_utm_source,
    row.signup_utm_medium,
    row.signup_utm_campaign,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" / ") : "—";
}

export function RecentSignupsTable({ rows }: { rows: RecentSignup[] }) {
  return (
    <div className="overflow-x-auto">
      <DataTable
        className="min-w-[860px]"
        columns={COLUMNS}
        rows={rows}
        rowKey={(row) => row.user_id}
        divider
        emptyState={<p className="text-sm text-fg/60">No sign-ups yet.</p>}
      />
    </div>
  );
}
