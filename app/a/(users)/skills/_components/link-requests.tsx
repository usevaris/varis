"use client";

import { Button } from "@/app/_shared/components/button";
import { showToast } from "@/app/_shared/components/toast";
import { useApproveSkillLink, useDeclineSkillLink } from "@/lib/queries/skills";
import type { LinkRequest } from "@/lib/skills/dashboard/dashboard";

// A repository pushed a skill with the same name as one published from the
// dashboard (L3). Approving lets the repository update it from now on, and
// publishes the push as its next version; installs stay. Declining keeps it
// on the dashboard, and the repository's copy keeps failing its check run.
export function LinkRequests({ requests }: { requests: LinkRequest[] }) {
  if (requests.length === 0) return null;
  return (
    <section className="flex flex-col gap-3">
      {requests.map((request) => (
        <LinkRequestRow key={request.id} request={request} />
      ))}
    </section>
  );
}

function LinkRequestRow({ request }: { request: LinkRequest }) {
  const approve = useApproveSkillLink();
  const decline = useDeclineSkillLink();
  const busy = approve.isPending || decline.isPending;
  const onError = (error: Error) => showToast("error", error.message);

  return (
    <div className="bg-warning/5 px-4 py-3 flex items-center justify-between gap-4">
      <p className="text-sm min-w-0">
        Let <span className="font-mono text-xs">{request.repository}</span>{" "}
        update{" "}
        <span className="font-medium">{request.skillName}</span>? Its next
        version comes from the repository, and agents keep their installs.
      </p>
      <div className="flex gap-2 shrink-0">
        <Button
          variant="ghost"
          disabled={busy}
          onClick={() =>
            decline.mutate(request.id, {
              onError,
              onSuccess: () =>
                showToast(
                  "neutral",
                  `${request.skillName} stays on the dashboard.`,
                ),
            })}
        >
          Decline
        </Button>
        <Button
          disabled={busy}
          onClick={() =>
            approve.mutate(request.id, {
              onError,
              onSuccess: () =>
                showToast(
                  "success",
                  `${request.repository} now publishes ${request.skillName}.`,
                ),
            })}
        >
          {approve.isPending ? "Approving…" : "Approve"}
        </Button>
      </div>
    </div>
  );
}
