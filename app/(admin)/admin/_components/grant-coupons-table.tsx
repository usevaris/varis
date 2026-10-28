"use client";

import {
  type DataTableColumn,
  DataTable,
} from "@/app/_shared/components/data-table";
import { CopyableText } from "@/app/_shared/components/metadata-item";
import type { GrantCoupon } from "@/lib/admin/grant-coupons";
import { formatDateTime } from "@/lib/format";
import { formatCredits } from "@/lib/money";

// A client component because DataTable's render props are functions, which
// can't cross from a server component. The server panel passes plain rows.

const COLUMNS: DataTableColumn<GrantCoupon>[] = [
  {
    key: "code",
    header: "Code",
    width: "1fr",
    // Only an unused code is worth copying.
    render: (row) => (
      <span className="tabular-nums">
        {row.consumed_at ? row.code : <CopyableText value={row.code} />}
      </span>
    ),
  },
  {
    key: "amount",
    header: "Amount",
    align: "right",
    render: (row) => (
      <span className="tabular-nums">{formatCredits(row.credits)}</span>
    ),
  },
  {
    key: "minted",
    header: "Minted",
    width: "1.2fr",
    // The viewer's time zone, which the server can't know.
    render: (row) => (
      <span suppressHydrationWarning className="text-fg/70">
        {formatDateTime(row.created_at)}
      </span>
    ),
  },
  {
    key: "redeemed",
    header: "Redeemed",
    width: "1.2fr",
    render: (row) =>
      row.consumed_at
        ? (
          <span suppressHydrationWarning className="text-fg/70">
            {formatDateTime(row.consumed_at)}
          </span>
        )
        : <span className="text-fg/50">Unused</span>,
  },
  {
    key: "redeemed_by",
    header: "Redeemed by",
    width: "2fr",
    render: (row) => (
      <span className="text-fg/70">
        {row.consumed_by_email ?? (row.consumed_at ? "Deleted account" : "")}
      </span>
    ),
  },
];

export function GrantCouponsTable({ rows }: { rows: GrantCoupon[] }) {
  return (
    <DataTable
      columns={COLUMNS}
      rows={rows}
      rowKey={(row) => row.id}
      divider
      emptyState={<p className="text-sm text-fg/60">No coupons minted yet.</p>}
    />
  );
}
