"use client";

import { StickyHeaderHeight } from "@/app/_shared/components/sticky-header-height";
import { NoteCard } from "@/app/_shared/components/note-card";
import { agentsListQuery } from "@/lib/queries/agent";
import { AgentsTable } from "./_components/agents-table";
import { CreateAgentDialog } from "./_components/create-agent-modal";
import { AgentsListSkeleton } from "./_components/agents-list-skeleton";

export default function AgentsPage() {
  const { data: agents, isPending, isError } = agentsListQuery();

  return (
    <div className="px-6 pb-16 h-full overflow-y-auto flex flex-col">
      <div className="sticky top-0 z-30 bg-bg py-3 flex items-center justify-between">
        <StickyHeaderHeight />
        <h1 className="text-xl font-medium">Agents</h1>
        <CreateAgentDialog isEmpty={!isPending && (agents?.length ?? 0) === 0} />
      </div>

      {isError
        ? <p className="text-sm text-danger">Could not load agents.</p>
        : isPending
        ? <AgentsListSkeleton />
        : agents.length === 0
        ? <EmptyState />
        : <AgentsTable agents={agents} />}
    </div>
  );
}

function EmptyState() {
  return (
    <div className="h-full w-full flex flex-col gap-2 justify-between">
      <p className="text-sm text-fg/70">No agents connected.</p>
      <NoteCard className="max-w-md w-full mb-6 self-end">
        <p className="text-sm font-medium">About Agents</p>
        <p className="text-xs text-fg/70">
          Agents find and invoke services they need to execute tasks for you.
          This includes accessing data, tools, skills, compute, and others not
          publicly accessible.
        </p>
        <p className="text-xs text-fg/70">
          Connect your AI client using the Varis MCP connector directly from
          Claude, ChatGPT, and others. To connect headless agents, create an
          agent key.
        </p>
      </NoteCard>
    </div>
  );
}
