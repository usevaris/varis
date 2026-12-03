"use client";

import { NoteCard } from "@/app/_shared/components/note-card";
import { useHandle } from "@/lib/queries/handle";
import { useSkillsOverview } from "@/lib/queries/skills";
import { HandleSetup } from "../_components/handle-setup";
import { LinkFailedToast } from "../_components/link-failed-toast";
import { LinkRequests } from "./_components/link-requests";
import { PublishFromGitHub } from "./_components/publish-from-github";
import { SkillsListSkeleton } from "./_components/skills-list-skeleton";
import { SkillsTable } from "./_components/skills-table";
import { UploadSkill } from "./_components/upload-skill";

const SKILLS_PATH = "/a/skills";

// /a/skills. A workspace without a handle sees only the handle setup, since
// every skill installs as handle/name. Then: the create actions, uploading
// a folder or publishing from GitHub, neither of which needs the other; any
// repository asking to take over a dashboard skill; and the owner's skills.
export default function SkillsPage() {
  const handle = useHandle();
  const overview = useSkillsOverview();
  const needsHandle = handle.data !== undefined && handle.data.slug === null;

  return (
    <div className="px-6 h-full flex flex-col gap-4 overflow-y-auto">
      <div className="pt-3 flex items-center justify-between">
        <h1 className="text-xl font-medium">Skills</h1>
        {!needsHandle && overview.data && (
          <div className="flex gap-3">
            <UploadSkill />
            <PublishFromGitHub setup={overview.data.setup} />
          </div>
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
            <LinkRequests requests={overview.data.linkRequests} />
            {overview.data.skills.length === 0
              ? <EmptyState />
              : <SkillsTable skills={overview.data.skills} />}
          </>
        )}
    </div>
  );
}

function EmptyState() {
  return (
    <div className="flex-1 flex flex-col gap-2 justify-between">
      <p className="text-sm text-fg/70">No skills published yet.</p>
      <NoteCard className="max-w-md w-full mb-6 self-end">
        <p className="text-sm font-medium">About skills</p>
        <p className="text-xs text-fg/70">
          A skill is a folder with a SKILL.md file that teaches an agent a task.
          Set a price in its metadata, publish it, and agents pay once to
          install it. Every later version reaches them as an update.
        </p>
      </NoteCard>
    </div>
  );
}
