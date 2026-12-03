"use client";

import {
  DataTable,
  type DataTableColumn,
} from "@/app/_shared/components/data-table";
import {
  StatusIndicator,
  type StatusTone,
} from "@/app/_shared/components/status-indicator";
import { creditsToUsdDecimal } from "@/lib/money";
import type { VersionDetail } from "@/lib/skills/dashboard/dashboard";
import { DateTime } from "@/app/_shared/components/date-time";

const STATUS: Record<
  VersionDetail["status"],
  { tone: StatusTone; label: string }
> = {
  approved: { tone: "success", label: "Approved" },
  held: { tone: "warning", label: "Held for review" },
  blocked: { tone: "danger", label: "Blocked" },
};

// What an update to this version costs agents that have an earlier one: set
// once, at publish time, from how much changed (spec, "Update pricing").
const TIER: Record<NonNullable<VersionDetail["tier"]>, string> = {
  free: "Free",
  qualifying: "10% of price",
  overhaul: "20% of price",
};

const columns: DataTableColumn<VersionDetail>[] = [
  {
    key: "number",
    header: "Version",
    align: "left",
    render: (v) => (
      <div className="flex gap-2 items-center">
        <StatusIndicator
          tone={STATUS[v.status].tone}
          label={STATUS[v.status].label}
        />
        <p className="text-sm">{v.number}</p>
      </div>
    ),
  },
  {
    key: "tier",
    header: "Update charge",
    align: "left",
    render: (v) => (
      <p className="text-sm text-fg/90">
        {v.tier ? TIER[v.tier] : "First version"}
      </p>
    ),
  },
  {
    key: "change",
    header: "Changed",
    align: "left",
    render: (v) =>
      v.changeBasisPoints === null
        ? null
        : <ChangeBars basisPoints={v.changeBasisPoints} />,
  },
  {
    key: "installs",
    header: "Installs",
    align: "left",
    render: (v) => <p className="text-sm">{v.liveInstalls}</p>,
  },
  {
    key: "usage",
    header: "Update checks",
    align: "left",
    render: (v) => <p className="text-sm">{v.usageCount}</p>,
  },
  {
    key: "earned",
    header: "Earned (USD)",
    align: "left",
    render: (v) => (
      <p className="text-sm">{creditsToUsdDecimal(v.earnedCredits)}</p>
    ),
  },
  {
    key: "published",
    header: "Published",
    align: "left",
    render: (v) => (
      <p className="text-sm text-fg/90">
        <DateTime value={v.createdAt} />
      </p>
    ),
  },
];

export function SkillVersions({ versions }: { versions: VersionDetail[] }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-sm font-medium">Versions</h2>
      <DataTable columns={columns} rows={versions} rowKey={(v) => v.id} />
    </section>
  );
}

/**
 * How much a version changed, as ten bars of 10% each. A bar fills in
 * green, its opacity the share of its 10% that changed: 6% is one bar at
 * 60%, and 58% is five full bars and a sixth at 80%. The rest show as a
 * faint track, so the scale reads at a glance.
 */
function ChangeBars({ basisPoints }: { basisPoints: number }) {
  const percent = Math.min(Math.max(basisPoints / 100, 0), 100);
  const label = `${Math.round(percent)}% changed`;
  return (
    <div className="flex gap-0.5" role="img" aria-label={label} title={label}>
      {Array.from({ length: 10 }, (_, i) => {
        const fill = Math.min(Math.max(percent - i * 10, 0), 10) / 10;
        return (
          <span key={i} className="relative h-3.5 w-1.5 bg-fg/8">
            {fill > 0 && (
              <span
                className="absolute inset-0 bg-success"
                style={{ opacity: fill }}
              />
            )}
          </span>
        );
      })}
    </div>
  );
}
