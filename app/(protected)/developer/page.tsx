"use client";

import { DeveloperResources } from "./_components/developer-resources";

export default function DeveloperPage() {
  return (
    <div className="px-6 h-full overflow-y-auto flex flex-col">
      <div className="py-3 sticky top-0 bg-bg z-50 flex items-center justify-between">
        <h1 className="text-xl font-semibold">Developer Resources</h1>
      </div>

      <DeveloperResources />
    </div>
  );
}
