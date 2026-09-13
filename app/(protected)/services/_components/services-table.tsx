"use client";

import {
  DataTable,
  type DataTableColumn,
} from "@/app/_shared/components/data-table";
import type { ServiceListRow } from "@/lib/queries/services";

function formatPrice(priceCredits: number): string {
  return `${(priceCredits / 100).toFixed(1)}¢`;
}

function formatUpdatedAt(updatedAt: string): string {
  return new Date(updatedAt).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

const columns: DataTableColumn<ServiceListRow>[] = [
  {
    key: "name",
    header: "Name",
    render: (service) => (
      <p className="text-sm">
        {service.name}
        {service.status === "draft" && (
          <span className="ml-2 rounded-full bg-fg/10 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-fg/60">
            Draft
          </span>
        )}
      </p>
    ),
  },
  {
    key: "slug",
    header: "Slug",
    render: (service) => (
      <code className="text-sm text-fg/70">{service.slug}</code>
    ),
  },
  {
    key: "type",
    header: "Type",
    render: (service) => (
      <p className="text-sm text-fg/80 capitalize">{service.service_type}</p>
    ),
  },
  {
    key: "price",
    header: "Price",
    align: "left",
    render: (service) => (
      <p className="text-sm text-fg/80">{formatPrice(service.price_credits)}</p>
    ),
  },
  {
    key: "endpoint",
    header: "Endpoint",
    render: (service) => (
      <code
        className="block max-w-xs truncate text-sm text-fg/60"
        title={service.endpoint_url}
      >
        {service.endpoint_url}
      </code>
    ),
  },
  {
    key: "updated",
    header: "Last updated",
    align: "left",
    render: (service) => (
      <p className="text-sm text-fg/60">{formatUpdatedAt(service.updated_at)}</p>
    ),
  },
];

export function ServicesTable({ services }: { services: ServiceListRow[] }) {
  return (
    <DataTable
      className="mt-4"
      columns={columns}
      rows={services}
      rowKey={(service) => service.id}
    />
  );
}
