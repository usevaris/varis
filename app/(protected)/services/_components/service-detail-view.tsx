"use client";

import { serviceCategoriesQuery } from "@/lib/queries/agent";
import {
  serviceDetailQuery,
  serviceRequestsQuery,
} from "@/lib/queries/services";
import { ServiceActionsBar } from "./service-actions-bar";
import { ServiceMetadata } from "./service-metadata";
import { ServiceContract } from "./service-contract";
import { ServiceRequests } from "./service-requests";
import { ServiceDetailSkeleton } from "./service-detail-skeleton";

const STATUS_BADGE: Record<string, string> = {
  draft: "bg-amber-500/10 text-amber-600",
  disabled: "bg-red-500/10 text-red-600",
};

export function ServiceDetailView({ serviceId }: { serviceId: string }) {
  const { data: service, isPending, isError } = serviceDetailQuery(serviceId);
  const { data: categories } = serviceCategoriesQuery();
  // Mounts the polling subscription now so it's ready ahead of the
  // requests table landing — see fetchServiceRequests in lib/queries/services.ts.
  serviceRequestsQuery(serviceId);

  if (isPending) {
    return <ServiceDetailSkeleton />;
  }

  if (isError || !service) {
    return <p className="p-6 text-sm text-red-600">Could not load service.</p>;
  }

  return (
    <div className="px-6 h-full flex flex-col overflow-y-auto">
      <div className="sticky top-0 bg-bg z-50 py-3 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <h1 className="text-lg font-semibold truncate">{service.name}</h1>
          {service.status !== "published" && (
            <span
              className={`shrink-0 rounded-full px-2 py-1 text-xs capitalize ${
                STATUS_BADGE[service.status]
              }`}
            >
              {service.status}
            </span>
          )}
        </div>

        <ServiceActionsBar service={service} />
      </div>

      <div className="flex flex-col">
        <ServiceMetadata service={service} categories={categories ?? []} />

        <ServiceContract service={service} />

        <ServiceRequests serviceName={service.name} />
      </div>
    </div>
  );
}
