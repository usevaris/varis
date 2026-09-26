"use client";

import {
  DataTable,
  type DataTableColumn,
} from "@/app/_shared/components/data-table";
import { creditToUsd } from "@/lib/money";
import type { ServiceListRow } from "@/lib/queries/services";

function formatPrice(priceCredits: number): string {
  return `${(priceCredits / 100).toFixed(1)}`;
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
    align: "left",
    render: (service) => (
      <div className="flex gap-2 items-center min-w-0">
        <span
          className={`rounded-full h-2 w-2 shrink-0 ${
            service.status === "draft"
              ? "bg-amber-500"
              : service.status === "disabled"
              ? "bg-red-500"
              : "bg-emerald-500"
          }`}
        />
        <p className="text-sm truncate min-w-0 flex-1">
          {service.name}
        </p>
      </div>
    ),
  },
  {
    key: "slug",
    header: "Slug",
    align: "left",
    render: (service) => <p className="text-sm text-fg/90">{service.slug}</p>,
  },
  {
    key: "type",
    header: "Type",
    align: "left",
    render: (service) => (
      <p className="text-sm text-fg capitalize">
        {service.service_type.replace("_", " ")}
      </p>
    ),
  },
  {
    key: "price",
    header: "Price (USD)",
    align: "left",
    render: (service) => (
      <p className="text-sm text-fg">
        {creditToUsd(service.price_credits)}
      </p>
    ),
  },
  {
    key: "method",
    header: "Method",
    align: "left",
    render: (service) => (
      <p className="font-mono text-xs text-fg/90">{service.method}</p>
    ),
  },
  {
    key: "endpoint",
    header: "Endpoint",
    align: "left",
    render: (service) => {
      const url = service.endpoint_url.replace("https://", "");
      const stripped = url.replace("www.", "");
      return (
        <p
          className="truncate text-sm text-fg/90"
          title={service.endpoint_url}
        >
          {stripped}
        </p>
      );
    },
  },
  {
    key: "updated",
    header: "Last updated",
    align: "left",
    render: (service) => (
      <p className="text-sm text-fg/90">
        {formatUpdatedAt(service.updated_at)}
      </p>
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
      href={(service) => `/services/${service.id}`}
    />
  );
}
