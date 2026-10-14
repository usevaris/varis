"use client";

import {
  CopyableText,
  MetadataItem,
} from "@/app/_shared/components/metadata-item";
import type { ServiceCategory } from "@/lib/queries/agent";
import { profileQuery } from "@/lib/queries/identity";
import type { ServiceDetail, ServicePublisher } from "@/lib/queries/services";
import { toTitleCase } from "./create-service-modal";
import { formatFullName } from "@/lib/format";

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

const STATUS_LABELS: Record<ServiceDetail["status"], string> = {
  draft: "Draft",
  published: "Published",
  disabled: "Disabled",
};

/** Full name, else email. Null when RLS hid the row: a teammate's. */
function publisherLabel(publisher: ServicePublisher | null): string {
  if (!publisher) return "Another member";
  return formatFullName(publisher.first_name, publisher.last_name) ||
    publisher.email;
}

export function ServiceMetadata({
  service,
  categories,
}: {
  service: ServiceDetail;
  categories: ServiceCategory[];
}) {
  const { data: profile } = profileQuery();
  const isYou = profile?.id === service.created_by_user_id;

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
      <MetadataItem label="Status">{STATUS_LABELS[service.status]}</MetadataItem>
      <MetadataItem label="Version">{service.version}</MetadataItem>

      <MetadataItem label="Type">
        {toTitleCase(service.service_type)}
      </MetadataItem>
      <MetadataItem label="Categories">{categoryLabels || "—"}</MetadataItem>
      <MetadataItem label="Price">
        {formatPrice(service.price_credits)}
      </MetadataItem>
      <MetadataItem label="Method">
        <span className="font-mono">{service.method}</span>
      </MetadataItem>

      <MetadataItem label="Endpoint URL">
        <CopyableText value={service.endpoint_url} />
      </MetadataItem>
      <MetadataItem label="Created by">
        {publisherLabel(service.created_by)}
        {isYou && <span className="text-fg/50">{" "}(you)</span>}
      </MetadataItem>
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
