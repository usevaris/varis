"use client";

import {
  DataTable,
  type DataTableColumn,
} from "@/app/_shared/components/data-table";
import { CopyableText } from "@/app/_shared/components/metadata-item";
import type { GrantCoupon } from "@/lib/admin/grant-coupons";
import { DateTime } from "@/app/_shared/components/date-time";
import { formatCredits } from "@/lib/money";

// A client component because DataTable's render props are functions, which
// can't cross from a server component. The server panel passes plain rows.

const COLUMNS: DataTableColumn<GrantCoupon>[] = [
  {
    key: "code",
    header: "Code",
    width: "1fr",
    // Only a code that can still redeem is worth copying.
    render: (row) => (
      <span className="tabular-nums">
        {grantCouponStatus(row) === "open"
          ? <CopyableText value={row.code} />
          : row.code}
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
        <DateTime value={row.created_at} />
      </span>
    ),
  },
  {
    key: "expires",
    header: "Expires",
    width: "1.2fr",
    render: (row) => (
      <span
        suppressHydrationWarning
        className={grantCouponStatus(row) === "expired"
          ? "text-danger"
          : "text-fg/70"}
      >
        {row.expires_at ? <DateTime value={row.expires_at} /> : "Never"}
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
            <DateTime value={row.consumed_at} />
          </span>
        )
        : (
          <span suppressHydrationWarning className="text-fg/50">
            {grantCouponStatus(row) === "expired" ? "Expired" : "Unused"}
          </span>
        ),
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

/**
 * Whether a coupon can still redeem. Read in the viewer's browser, so it
 * may differ from the server's render by a moment around the expiry.
 */
function grantCouponStatus(row: GrantCoupon): "open" | "redeemed" | "expired" {
  if (row.consumed_at) return "redeemed";
  if (row.expires_at && new Date(row.expires_at) <= new Date()) {
    return "expired";
  }
  return "open";
}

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
