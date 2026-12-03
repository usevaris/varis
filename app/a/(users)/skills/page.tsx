"use client";

import { StickyHeaderHeight } from "@/app/_shared/components/sticky-header-height";
import { useState } from "react";
import { Button } from "@/app/_shared/components/button";
import { NoteCard } from "@/app/_shared/components/note-card";
import { useHandle } from "@/lib/queries/handle";
import { useSkillsOverview } from "@/lib/queries/skills";
import { HandleSetup } from "../_components/handle-setup";
import { LinkFailedToast } from "../_components/link-failed-toast";
import { AddSkill } from "./_components/add-skill";
import { LinkRequestsNotice } from "./_components/link-requests";
import { SkillsListSkeleton } from "./_components/skills-list-skeleton";
import { SkillsTable } from "./_components/skills-table";

const SKILLS_PATH = "/a/skills";

// /a/skills. A workspace without a handle sees only the handle setup, since
// every skill installs as handle/name. Then: Add a skill, which offers an
// upload or GitHub, neither needing the other; any repository asking to
// take over a dashboard skill; and the owner's skills.
export default function SkillsPage() {
  const handle = useHandle();
  const overview = useSkillsOverview();
  const needsHandle = handle.data !== undefined && handle.data.slug === null;
  // While the dialog is open, the page behind it hides its own Add a skill
  // button and About card, so only the dialog asks anything.
  const [adding, setAdding] = useState(false);

  return (
    <div className="px-6 pb-16 h-full flex flex-col gap-4 overflow-y-auto">
      <div className="sticky top-0 z-30 bg-bg py-3 flex items-center justify-between">
        <StickyHeaderHeight />
        <h1 className="text-xl font-medium">Skills</h1>
        {!needsHandle && overview.data && !adding && (
          // Orange only while there are no skills yet, as Add service and
          // Add agent are: then it's the page's one call to action.
          <Button
            variant={overview.data.skills.length === 0
              ? "primary"
              : "secondary"}
            onClick={() => setAdding(true)}
          >
            Add a skill
          </Button>
        )}
      </div>

      {handle.isError || overview.isError
        ? <p className="text-sm text-danger">Could not load skills.</p>
        : handle.isPending
        ? <SkillsListSkeleton />
        : needsHandle
        ? <HandleSetup state={handle.data} returnPath={SKILLS_PATH} />
        : overview.isPending
        ? <SkillsListSkeleton />
        : (
          <>
            <LinkFailedToast path={SKILLS_PATH} />
            <LinkRequestsNotice requests={overview.data.linkRequests} />
            {overview.data.skills.length === 0
              ? <EmptyState showAbout={!adding} />
              : (
                <SkillsTable
                  skills={overview.data.skills}
                  linkRequests={overview.data.linkRequests}
                />
              )}
            <AddSkill
              setup={overview.data.setup}
              open={adding}
              onClose={() => setAdding(false)}
            />
          </>
        )}
    </div>
  );
}

function EmptyState({ showAbout }: { showAbout: boolean }) {
  return (
    <div className="flex-1 flex flex-col gap-2 justify-between">
      <p className="text-sm text-fg/70">No skills published yet.</p>
      {showAbout && (
        <NoteCard className="max-w-md w-full mb-6 self-end">
          <p className="text-sm font-medium">About skills</p>
          <p className="text-xs text-fg/70">
            A skill is a folder with a SKILL.md file that teaches an agent a
            task. Set a price in its metadata, publish it, and agents pay once
            to install it. Every later version reaches them as an update.
          </p>
        </NoteCard>
      )}
    </div>
  );
}
