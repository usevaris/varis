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
import { formatDate } from "./skills-table";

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
    render: (v) => (
      <p className="text-sm text-fg/90">
        {v.changeBasisPoints === null
          ? ""
          : `${Math.round(v.changeBasisPoints / 100)}%`}
      </p>
    ),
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
      <p className="text-sm text-fg/90">{formatDate(v.createdAt)}</p>
    ),
  },
];

export function SkillVersions({ versions }: { versions: VersionDetail[] }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-sm font-medium">Versions</h2>
      <p className="text-xs text-fg/60">
        Update checks count each time an agent checked for an update on that
        version, before a task: an estimate of use.
      </p>
      <DataTable columns={columns} rows={versions} rowKey={(v) => v.id} />
    </section>
  );
}
