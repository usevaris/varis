"use client";

import { GitPullRequestArrow } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button, type ButtonSize } from "@/app/_shared/components/button";
import { showToast } from "@/app/_shared/components/toast";
import {
  useApproveSkillLinks,
  useDeclineSkillLinks,
} from "@/lib/queries/skills";
import type { LinkRequest } from "@/lib/skills/dashboard/dashboard";

// A repository pushed skills with the same names as ones published from the
// dashboard (L3). Approving lets the repository update them from now on, and
// publishes its push as their next versions; installs stay. Declining keeps
// them on the dashboard, and the repository's copies keep failing their
// check runs.
//
// Three places ask, so a busy repository never floods the page:
//
//   LinkRequestsNotice     one line above the skills table for every
//                          request, with Approve all and Decline all
//   LinkRequestIcon        a git icon by each asking skill's name; hovering
//                          it offers that skill's Approve and Decline
//   SkillLinkRequestNotice the top of the skill's own page

/** The notice over the skills table: every request, one answer for all. */
export function LinkRequestsNotice({ requests }: { requests: LinkRequest[] }) {
  if (requests.length === 0) return null;
  const repositories = [...new Set(requests.map((r) => r.repository))];
  const count = requests.length;
  const many = count > 1;

  return (
    <div className="bg-warning/5 px-4 py-3 flex items-center justify-between gap-6">
      <div className="flex items-center gap-3 min-w-0">
        <GitPullRequestArrow className="size-4 shrink-0 text-warning" />
        <p className="text-sm min-w-0">
          <Repositories names={repositories} />{" "}
          {repositories.length === 1 ? "wants" : "want"} to update {count}{" "}
          {many ? "skills" : "skill"}.{" "}
          <span className="text-fg/60">
            Their next versions will be pulled from the repository.
          </span>
        </p>
      </div>
      <Decision
        requests={requests}
        approveLabel={many ? "Approve all" : "Approve"}
        declineLabel={many ? "Decline all" : "Decline"}
      />
    </div>
  );
}

/** The top of a skill's page, while a repository asks to update it. */
export function SkillLinkRequestNotice({ request }: { request: LinkRequest }) {
  return (
    <div className="bg-warning/5 px-4 py-3 flex items-center justify-between gap-6">
      <div className="flex items-center gap-3 min-w-0">
        <GitPullRequestArrow className="size-4 shrink-0 text-warning" />
        <p className="text-sm min-w-0">
          <span className="font-mono font-bold text-xs">{request.repository}</span>{" "}
          wants to update this skill.{" "}
          <span className="text-fg/60">
            Future versions will be pulled from the repository.
          </span>
        </p>
      </div>
      <Decision
        requests={[request]}
        approveLabel="Approve"
        declineLabel="Decline"
      />
    </div>
  );
}

/** Hide the popover this long after the pointer leaves, so it can cross the gap. */
const CLOSE_DELAY_MS = 150;

/**
 * The git icon by a skill's name in the table. Hovering it opens a small
 * panel with the request and its two answers. The panel is drawn on
 * document.body, since the table clips its cells, and stops its clicks
 * there, since the row it sits in is a link to the skill.
 */
export function LinkRequestIcon({ request }: { request: LinkRequest }) {
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const closing = useRef<ReturnType<typeof setTimeout> | null>(null);

  const keepOpen = () => {
    if (closing.current) clearTimeout(closing.current);
    closing.current = null;
  };
  const closeSoon = () => {
    keepOpen();
    closing.current = setTimeout(() => setAnchor(null), CLOSE_DELAY_MS);
  };
  useEffect(() => keepOpen, []);

  return (
    <span
      className="flex shrink-0"
      aria-label={`${request.repository} wants to update this skill`}
      onMouseEnter={(event) => {
        keepOpen();
        setAnchor(event.currentTarget.getBoundingClientRect());
      }}
      onMouseLeave={closeSoon}
    >
      <GitPullRequestArrow className="size-3.5 text-warning" />
      {anchor && (
        <LinkRequestPopover
          request={request}
          anchor={anchor}
          onEnter={keepOpen}
          onLeave={closeSoon}
        />
      )}
    </span>
  );
}

/** Gap between the icon and the panel, in pixels. */
const GAP_PX = 8;

/** Closest the panel comes to the window's edge, in pixels. */
const EDGE_PX = 8;

function LinkRequestPopover({ request, anchor, onEnter, onLeave }: {
  request: LinkRequest;
  anchor: DOMRect;
  onEnter: () => void;
  onLeave: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Null until measured, so the panel never shows in the wrong place first.
  const [position, setPosition] = useState<
    { top: number; left: number } | null
  >(
    null,
  );

  // Below the icon, or above it when there's no room below, as near the
  // bottom of the window. Starts at the icon, nudged left if it would run
  // past the window's right edge.
  useLayoutEffect(() => {
    const width = ref.current?.offsetWidth ?? 0;
    const height = ref.current?.offsetHeight ?? 0;
    const fitsBelow =
      anchor.bottom + GAP_PX + height <= window.innerHeight - EDGE_PX;
    const top = fitsBelow
      ? anchor.bottom + GAP_PX
      : Math.max(EDGE_PX, anchor.top - GAP_PX - height);
    const left = Math.max(
      EDGE_PX,
      Math.min(anchor.left, window.innerWidth - width - EDGE_PX),
    );
    setPosition({ top, left });
  }, [anchor]);

  return createPortal(
    <div
      ref={ref}
      role="dialog"
      aria-label="Repository link request"
      style={position ?? { top: 0, left: 0, visibility: "hidden" }}
      className="fixed z-[100] w-72 bg-bg border border-line-strong p-4 flex flex-col gap-3"
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
      // The panel is drawn outside the row, but React still bubbles its
      // events through the row's link; stop them here.
      onClick={(event) => {
        event.stopPropagation();
        event.preventDefault();
      }}
    >
      <p className="text-sm">
        <span className="font-mono font-bold text-xs">
          {request.repository}
        </span>{" "}
        wants to update{" "}
        <span className="font-mono font-bold text-xs">{request.skillName}
        </span>.
      </p>
      <Decision
        requests={[request]}
        approveLabel="Approve"
        declineLabel="Decline"
        size="small"
      />
    </div>,
    document.body,
  );
}

/** Decline and Approve for one request or many, with what happened as a toast. */
function Decision({ requests, approveLabel, declineLabel, size = "default" }: {
  requests: LinkRequest[];
  approveLabel: string;
  declineLabel: string;
  size?: ButtonSize;
}) {
  const approve = useApproveSkillLinks();
  const decline = useDeclineSkillLinks();
  const busy = approve.isPending || decline.isPending;
  const ids = requests.map((r) => r.id);
  const subject = requests.length === 1
    ? requests[0]!.skillName
    : `${requests.length} skills`;
  const onError = (error: Error) => showToast("error", error.message);

  return (
    <div className="flex gap-2 shrink-0">
      <Button
        variant="ghost"
        size={size}
        disabled={busy}
        onClick={() =>
          decline.mutate(ids, {
            onError,
            onSuccess: () =>
              showToast(
                "neutral",
                `${subject} ${
                  requests.length === 1 ? "stays" : "stay"
                } on the dashboard.`,
              ),
          })}
      >
        {declineLabel}
      </Button>
      <Button
        size={size}
        disabled={busy}
        onClick={() =>
          approve.mutate(ids, {
            onError,
            onSuccess: () =>
              showToast(
                "success",
                `${subject} now ${
                  requests.length === 1 ? "updates" : "update"
                } from the repository.`,
              ),
          })}
      >
        {approve.isPending ? "Approving…" : approveLabel}
      </Button>
    </div>
  );
}

/** "a", "a and b", "a, b, and c", each in code font. */
function Repositories({ names }: { names: string[] }) {
  return (
    <>
      {names.map((name, i) => (
        <span key={name}>
          {i > 0 && (i === names.length - 1
            ? (names.length > 2 ? ", and " : " and ")
            : ", ")}
          <span className="font-mono text-xs">{name}</span>
        </span>
      ))}
    </>
  );
}
