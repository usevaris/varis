"use client";

import { DateTime } from "@/app/_shared/components/date-time";
import {
  DataTable,
  type DataTableColumn,
} from "@/app/_shared/components/data-table";
import {
  StatusIndicator,
  type StatusTone,
} from "@/app/_shared/components/status-indicator";
import { creditsToUsdDecimal, creditToUsd } from "@/lib/money";
import type { SkillSummary } from "@/lib/skills/dashboard/dashboard";

/** Live, held for review, blocked, or deprecated, from the skill and its newest version. */
export function skillState(
  skill: Pick<SkillSummary, "deprecated" | "latestVersion">,
): {
  tone: StatusTone;
  label: string;
} {
  if (skill.deprecated) return { tone: "danger", label: "Deprecated" };
  if (skill.latestVersion?.status === "held") {
    return { tone: "warning", label: "Newest version held for review" };
  }
  if (skill.latestVersion?.status === "blocked") {
    return { tone: "danger", label: "Newest version blocked" };
  }
  return { tone: "success", label: "Live" };
}

// Version, price, and installs hold a few characters each, so they take a
// fixed narrow width and leave the room to the name.
const columns: DataTableColumn<SkillSummary>[] = [
  {
    key: "name",
    header: "Name",
    align: "left",
    render: (skill) => {
      const state = skillState(skill);
      return (
        <div className="flex gap-2 items-center min-w-0">
          <StatusIndicator tone={state.tone} label={state.label} />
          <p className="text-sm truncate min-w-0 flex-1">{skill.name}</p>
        </div>
      );
    },
  },
  {
    key: "version",
    header: "Version",
    align: "center",
    width: "5rem",
    render: (skill) => (
      <p className="text-sm text-fg/90">
        {skill.latestVersion?.number ?? "None"}
      </p>
    ),
  },
  {
    key: "price",
    header: "Price (USD)",
    align: "center",
    width: "6.5rem",
    render: (skill) => (
      <p className="text-sm">
        {skill.priceCredits === 0 ? "Free" : creditToUsd(skill.priceCredits)}
      </p>
    ),
  },
  {
    key: "source",
    header: "Source/Repository",
    align: "left",
    render: (skill) => (
      <p
        className="text-sm text-fg/90 truncate"
        title={skill.repository ?? undefined}
      >
        {skill.repository ?? "Dashboard"}
      </p>
    ),
  },
  {
    key: "installs",
    header: "Installs",
    align: "center",
    width: "5rem",
    render: (skill) => <p className="text-sm">{skill.liveInstalls}</p>,
  },
  {
    key: "earned",
    header: "Earned (USD)",
    align: "center",
    render: (skill) => (
      <p className="text-sm">{creditsToUsdDecimal(skill.earnedCredits)}</p>
    ),
  },
  {
    key: "updated",
    header: "Last updated",
    align: "left",
    render: (skill) => (
      <p className="text-sm text-fg/90 tabular-nums">
        <DateTime value={skill.updatedAt} />
      </p>
    ),
  },
];

export function SkillsTable({ skills }: { skills: SkillSummary[] }) {
  return (
    <DataTable
      columns={columns}
      rows={skills}
      rowKey={(skill) => skill.id}
      href={(skill) => `/a/skills/${skill.id}`}
    />
  );
}
