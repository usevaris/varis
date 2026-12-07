"use client";

import { StickyHeaderHeight } from "@/app/_shared/components/sticky-header-height";
import { NoteCard } from "@/app/_shared/components/note-card";
import { useHandle } from "@/lib/queries/handle";
import { HandleSetup } from "../_components/handle-setup";
import { servicesListQuery } from "@/lib/queries/services";
import { ServicesTable } from "./_components/services-table";
import { CreateServiceModal } from "./_components/create-service-modal";
import { ServicesListSkeleton } from "./_components/services-list-skeleton";

// A workspace without a handle sees only the handle setup: services will be
// named handle/slug, as skills are.
export default function ServicesPage() {
  const handle = useHandle();
  const { data: services, isPending, isError } = servicesListQuery();
  const needsHandle = handle.data !== undefined && handle.data.slug === null;

  return (
    <div className="px-6 pb-16 h-full overflow-y-auto flex flex-col">
      <div className="sticky top-0 z-30 bg-bg py-3 flex items-center justify-between">
        <StickyHeaderHeight />
        <h1 className="text-xl font-medium">Services</h1>
        {handle.data && !needsHandle && (
          <CreateServiceModal
            isEmpty={!isPending && (services?.length ?? 0) === 0}
          />
        )}
      </div>

      {isError || handle.isError
        ? <p className="text-sm text-danger">Could not load services.</p>
        : isPending || handle.isPending
        ? <ServicesListSkeleton />
        : needsHandle
        ? <HandleSetup state={handle.data} returnPath="/a/services" />
        : services.length === 0
        ? <EmptyState />
        : <ServicesTable services={services} />}
    </div>
  );
}

function EmptyState() {
  return (
    <div className="h-full w-full flex flex-col gap-2 justify-between">
      <p className="text-sm text-fg/70">No services created yet.</p>
      <NoteCard className="max-w-md w-full mb-6 self-end">
        <p className="text-sm font-medium">About Services</p>
        <p className="text-xs text-fg/70">
          A service is one endpoint, one price, and one input/output shape.
          Agents discover and invoke it by the categories you assign it to. Set
          a price to charge agents per successful invocation.
        </p>
      </NoteCard>
    </div>
  );
}
