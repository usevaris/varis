"use client";

import { AuroraCard } from "@/app/_shared/components/aurora-card";
import { servicesListQuery } from "@/lib/queries/services";
import { ServicesTable } from "./_components/services-table";
import { CreateServiceModal } from "./_components/create-service-modal";
import { ServicesListSkeleton } from "./_components/services-list-skeleton";

export default function ServicesPage() {
  const { data: services, isPending, isError } = servicesListQuery();

  return (
    <div className="px-6 h-full flex flex-col">
      <div className="py-3 flex items-center justify-between">
        <h1 className="text-xl font-semibold">Services</h1>
        <CreateServiceModal
          isEmpty={!isPending && (services?.length ?? 0) === 0}
        />
      </div>

      {isError
        ? <p className="text-sm text-red-600">Could not load services.</p>
        : isPending
        ? <ServicesListSkeleton />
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
      <AuroraCard className="max-w-md w-full mb-6 self-end">
        <p className="text-sm font-semibold">About Services</p>
        <p className="text-xs text-fg/70">
          A service is one endpoint, one price, and one input/output shape.
          Agents discover and invoke it by the categories you assign it to. Set a price to charge agents per successful invocation.
        </p>
      </AuroraCard>
    </div>
  );
}
