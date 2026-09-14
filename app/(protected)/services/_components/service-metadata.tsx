"use client";

import {
  CopyableText,
  MetadataItem,
} from "@/app/_shared/components/metadata-item";
import type { ServiceCategory } from "@/lib/queries/agent";
import type { ServiceDetail } from "@/lib/queries/services";
import { toTitleCase } from "./create-service-modal";

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function formatPrice(priceCredits: number): string {
  return priceCredits === 0
    ? "Free"
    : `$${(priceCredits / 10000).toFixed(3)} per req`;
}

export function ServiceMetadata({
  service,
  categories,
}: {
  service: ServiceDetail;
  categories: ServiceCategory[];
}) {
  const categoryLabels = service.service_category_assignments
    .map((a) =>
      categories.find((c) => c.slug === a.category_slug)?.label ??
        a.category_slug
    )
    .join(", ");

  return (
    <div className="grid grid-cols-1 gap-x-10 gap-y-6 py-4 my-2 sm:grid-cols-4">
      <MetadataItem label="ID">
        <CopyableText value={service.id} />
      </MetadataItem>
      <MetadataItem label="Slug">{service.slug}</MetadataItem>
      <MetadataItem label="Type">
        {toTitleCase(service.service_type)}
      </MetadataItem>
      <MetadataItem label="Categories">{categoryLabels || "—"}</MetadataItem>

      <MetadataItem label="Price">
        {formatPrice(service.price_credits)}
      </MetadataItem>
      <MetadataItem label="Endpoint URL">
        <CopyableText value={service.endpoint_url} />
      </MetadataItem>
      <MetadataItem label="Version">{service.version}</MetadataItem>
      <MetadataItem label="Created">
        {formatDate(service.created_at)}
      </MetadataItem>

      <MetadataItem label="Last updated">
        {formatDate(service.updated_at)}
      </MetadataItem>
      <MetadataItem label="Published at">
        {service.published_at ? formatDate(service.published_at) : "—"}
      </MetadataItem>
    </div>
  );
}
