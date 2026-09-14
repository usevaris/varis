"use client";

import { developerKeysListQuery } from "@/lib/queries/developer";
import { DeveloperResources } from "./_components/developer-resources";
import { DeveloperKeysTable } from "./_components/developer-keys-table";
import { CreateDeveloperKeyDialog } from "./_components/create-developer-key-modal";
import { DeveloperKeysListSkeleton } from "./_components/developer-keys-list-skeleton";

export default function DeveloperPage() {
  const { data: keys, isPending, isError } = developerKeysListQuery();

  return (
    <div className="px-6 h-full overflow-y-auto flex flex-col">
      <div className="py-3 sticky top-0 bg-bg z-50 flex items-center justify-between">
        <h1 className="text-xl font-semibold">Developer</h1>
        <CreateDeveloperKeyDialog
          isEmpty={!isPending && (keys?.length ?? 0) === 0}
        />
      </div>

      <DeveloperResources />

      {isError
        ? <p className="text-sm text-red-600">Could not load developer keys.</p>
        : isPending
        ? <DeveloperKeysListSkeleton />
        : keys.length === 0
        ? <EmptyState />
        : <DeveloperKeysTable keys={keys} />}
    </div>
  );
}

function EmptyState() {
  return (
    <div className="h-full w-full mt-8 flex flex-col gap-2 justify-between">
      <p className="text-sm text-fg/70">No developer API keys yet.</p>
      <div className="waitlist-arc shadow-sm max-w-md w-full flex flex-col gap-2 mb-6 self-end p-4 rounded-2xl">
        <p className="text-sm font-semibold">About Developer Keys</p>
        <p className="text-xs text-fg/70">
          Developer API keys authenticate the SDK and CLI. Anything holding one
          can publish services on your behalf and read your transaction data.
        </p>
      </div>
    </div>
  );
}
