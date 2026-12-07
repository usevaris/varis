"use client";

import { StickyHeaderHeight } from "@/app/_shared/components/sticky-header-height";
import { Badge, type BadgeTone } from "@/app/_shared/components/badge";
import { serviceCategoriesQuery } from "@/lib/queries/agent";
import { serviceDetailQuery } from "@/lib/queries/services";
import { ServiceActionsBar } from "./service-actions-bar";
import { ServiceMetadata } from "./service-metadata";
import { ServiceContract } from "./service-contract";
import { ServiceRequests } from "./service-requests";
import { ServiceDetailSkeleton } from "./service-detail-skeleton";

const STATUS_BADGE: Record<string, { tone: BadgeTone; label: string }> = {
  draft: { tone: "warning", label: "Draft" },
  disabled: { tone: "critical", label: "Disabled" },
};

export function ServiceDetailView({ serviceId }: { serviceId: string }) {
  const { data: service, isPending, isError } = serviceDetailQuery(serviceId);
  const { data: categories } = serviceCategoriesQuery();

  if (isPending) {
    return <ServiceDetailSkeleton />;
  }

  if (isError || !service) {
    return <p className="p-6 text-sm text-danger">Could not load service.</p>;
  }

  return (
    <div className="px-6 pb-16 h-full flex flex-col overflow-y-auto">
      <div className="sticky top-0 bg-bg z-50 py-3 flex items-center justify-between gap-4">
        <StickyHeaderHeight />
        <div className="flex items-center gap-3 min-w-0">
          <h1 className="text-lg font-medium truncate">{service.name}</h1>
          {service.status !== "published" && (
            <Badge tone={STATUS_BADGE[service.status].tone}>
              {STATUS_BADGE[service.status].label}
            </Badge>
          )}
        </div>

        <ServiceActionsBar service={service} />
      </div>

      <div className="flex flex-col">
        <ServiceMetadata service={service} categories={categories ?? []} />

        <ServiceContract service={service} />

        <ServiceRequests serviceId={service.id} />
      </div>
    </div>
  );
}
