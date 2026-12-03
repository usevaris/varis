"use client";

import type { ReactNode } from "react";
import { InvocationStatusCell } from "@/app/_shared/components/invocation-status";
import {
  CopyableText,
  MetadataItem,
} from "@/app/_shared/components/metadata-item";
import { SidePanel } from "@/app/_shared/components/side-panel";
import { Skeleton } from "@/app/_shared/components/skeleton";
import { DateTime } from "@/app/_shared/components/date-time";
import { serviceCategoriesQuery } from "@/lib/queries/agent";
import {
  type FailureReason,
  type InvocationDetail,
  invocationDetailQuery,
} from "@/lib/queries/invocations";
import { toTitleCase } from "@/app/a/(users)/services/_components/create-service-modal";
import { creditToUsd } from "@/lib/money";

// Invocation details in a SidePanel, opened from either Requests table. Every
// section is the same two-column grid, so values line up down the whole panel;
// long IDs truncate and copy in full on click.
//
// Seen by both sides of a call, so it shows nothing about the consumer's
// agent beyond its ID: providers must not learn who their callers are.

const FAILURE_LABELS: Record<FailureReason, string> = {
  provider_error: "Provider error",
  timeout: "Timeout",
  schema_violation: "Schema violation",
  gateway_error: "Varis error",
  provider_stopped_reporting: "Stopped reporting",
  deadline_exceeded: "Deadline exceeded",
  output_too_large: "Output too large",
};

function SectionHeading({ children }: { children: ReactNode }) {
  // pr-10 keeps the first heading clear of the panel's floating close button.
  return (
    <h3 className="mb-5 pr-10 mt-3 text-base font-medium text-fg">
      {children}
    </h3>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <SectionHeading>{title}</SectionHeading>
      <div className="grid grid-cols-2 gap-x-6 gap-y-6">{children}</div>
    </section>
  );
}

function Copyable({ value }: { value: string | null | undefined }) {
  return value ? <CopyableText value={value} /> : <>—</>;
}

function statusCode(invocation: InvocationDetail): string {
  if (invocation.failure_reason === "timeout") return "N/A";
  return invocation.provider_status_code?.toString() ?? "—";
}

function failureReason(invocation: InvocationDetail): string {
  if (invocation.status === "success") return "N/A";
  if (!invocation.failure_reason) return "—";
  return FAILURE_LABELS[invocation.failure_reason];
}

function InvocationDetails({ invocation }: { invocation: InvocationDetail }) {
  const { data: categories } = serviceCategoriesQuery();
  const categoryLabels = (
    invocation.service?.service_category_assignments ?? []
  ).map(
    ({ category_slug }) =>
      categories?.find((c) => c.slug === category_slug)?.label ??
        category_slug,
  );

  return (
    <div className="flex flex-col gap-10">
      <Section title="Invocation">
        <MetadataItem label="Invocation ID">
          <Copyable value={invocation.id} />
        </MetadataItem>
        <MetadataItem label="Request ID">
          <Copyable value={invocation.request_id} />
        </MetadataItem>
        <MetadataItem label="Idempotency key">
          <Copyable value={invocation.idempotency_key} />
        </MetadataItem>
        {
          /* The provider's price. The buyer paid this plus the fee, which the
            transaction row records. */
        }
        <MetadataItem label="Service price (USD)">
          {creditToUsd(invocation.price_credits)}
        </MetadataItem>
        <MetadataItem label="Created">
          <DateTime value={invocation.created_at} />
        </MetadataItem>
        <MetadataItem label="Started">
          <DateTime value={invocation.provider_started_at} />
        </MetadataItem>
        <MetadataItem label="Provider responded">
          <DateTime value={invocation.provider_completed_at} />
        </MetadataItem>
        <MetadataItem label="Execution completed">
          <DateTime value={invocation.completed_at} />
        </MetadataItem>
      </Section>

      <Section title="Result">
        <MetadataItem label="Status">
          <InvocationStatusCell
            status={invocation.status}
            progressPercent={invocation.progress_percent}
          />
        </MetadataItem>
        <MetadataItem label="Provider status code">
          {statusCode(invocation)}
        </MetadataItem>
        <MetadataItem label="Failure reason">
          {failureReason(invocation)}
        </MetadataItem>
      </Section>

      <Section title="Service">
        <MetadataItem label="Service ID">
          <Copyable value={invocation.service_id} />
        </MetadataItem>
        <MetadataItem label="Provider ID">
          <Copyable value={invocation.provider_owner_id} />
        </MetadataItem>
        <MetadataItem label="Name">
          {invocation.service?.name ?? "—"}
        </MetadataItem>
        <MetadataItem label="Type of Service">
          {toTitleCase(invocation.service?.service_type ?? "—")}
        </MetadataItem>
        <MetadataItem label="Provider">
          {invocation.provider?.name ?? "—"}
        </MetadataItem>
        <MetadataItem label="Slug">
          {invocation.service?.slug ?? "—"}
        </MetadataItem>
        <MetadataItem label="Published">
          <DateTime value={invocation.service?.published_at ?? null} />
        </MetadataItem>
        <MetadataItem label="Categories">
          {categoryLabels.length === 0
            ? (
              "—"
            )
            : (
              <div className="flex flex-wrap gap-1.5">
                {categoryLabels.join(", ")}
              </div>
            )}
        </MetadataItem>
      </Section>

      <Section title="Agent">
        <MetadataItem label="Agent ID">
          <Copyable value={invocation.agent_id} />
        </MetadataItem>
      </Section>

      <section>
        <SectionHeading>Events</SectionHeading>
        <p className="text-xs text-fg/50">
          Coming soon. Step-by-step events for this request will show up here.
        </p>
      </section>
    </div>
  );
}

function DetailsSkeleton() {
  return (
    <div className="flex flex-col gap-10">
      {[8, 3, 7].map((rows, i) => (
        <div key={i} className="flex flex-col gap-5">
          <Skeleton className="h-5 w-24" />
          <div className="grid grid-cols-2 gap-x-6 gap-y-6">
            {Array.from(
              { length: rows },
              (_, j) => (
                <div key={j} className="flex flex-col gap-1.5">
                  <Skeleton className="h-2.5 w-16" />
                  <Skeleton className="h-4 w-28" />
                </div>
              ),
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

export function InvocationPanel({
  invocationId,
  open,
  onClose,
}: {
  invocationId: string | null;
  open: boolean;
  onClose: () => void;
}) {
  const { data, isPending, isError } = invocationDetailQuery(invocationId);

  let body: ReactNode;
  if (isError) {
    body = <p className="text-sm text-danger">Could not load this request.</p>;
  } else if (isPending || !data) {
    body = <DetailsSkeleton />;
  } else {
    body = <InvocationDetails invocation={data} />;
  }

  return (
    <SidePanel open={open} onClose={onClose} label="Invocation details">
      {body}
    </SidePanel>
  );
}
