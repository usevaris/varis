"use client";

import type { ReactNode } from "react";
import { InvocationStatusCell } from "@/app/_shared/components/invocation-status";
import {
  CopyableText,
  MetadataItem,
} from "@/app/_shared/components/metadata-item";
import { SidePanel } from "@/app/_shared/components/side-panel";
import { Skeleton } from "@/app/_shared/components/skeleton";
import { formatCreditsAsUsd, formatDateTime } from "@/lib/format";
import { serviceCategoriesQuery } from "@/lib/queries/agent";
import {
  invocationDetailQuery,
  type FailureReason,
  type InvocationDetail,
} from "@/lib/queries/invocations";

// Invocation details in a SidePanel, opened from either Requests table. At
// ~380px wide, each section is a two-column grid, and IDs span both columns.

const FAILURE_LABELS: Record<FailureReason, string> = {
  provider_error: "Provider error",
  timeout: "Timeout",
  schema_violation: "Schema violation",
};

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-t border-fg/5 py-5 first:border-t-0 first:pt-1">
      <h3 className="mb-3 text-xs font-semibold text-fg/80">{title}</h3>
      <div className="grid grid-cols-2 gap-x-4 gap-y-4">{children}</div>
    </section>
  );
}

/** Full-width row for long values such as IDs. */
function Wide({ children }: { children: ReactNode }) {
  return <div className="col-span-2 min-w-0">{children}</div>;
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
    <>
      <Section title="Invocation">
        <Wide>
          <MetadataItem label="Invocation ID">
            <Copyable value={invocation.id} />
          </MetadataItem>
        </Wide>
        <Wide>
          <MetadataItem label="Request ID">
            <Copyable value={invocation.request_id} />
          </MetadataItem>
        </Wide>
        <Wide>
          <MetadataItem label="Idempotency key">
            <Copyable value={invocation.idempotency_key} />
          </MetadataItem>
        </Wide>
        <MetadataItem label="Price">
          {formatCreditsAsUsd(invocation.price_credits)}
        </MetadataItem>
        <MetadataItem label="Created">
          {formatDateTime(invocation.created_at)}
        </MetadataItem>
        <MetadataItem label="Started">
          {formatDateTime(invocation.provider_started_at)}
        </MetadataItem>
        <MetadataItem label="Provider responded">
          {formatDateTime(invocation.provider_completed_at)}
        </MetadataItem>
        <MetadataItem label="Execution completed">
          {formatDateTime(invocation.completed_at)}
        </MetadataItem>
      </Section>

      <Section title="Result">
        <MetadataItem label="Status">
          <InvocationStatusCell status={invocation.status} />
        </MetadataItem>
        <MetadataItem label="Provider status code">
          {statusCode(invocation)}
        </MetadataItem>
        <Wide>
          <MetadataItem label="Failure reason">
            {failureReason(invocation)}
          </MetadataItem>
        </Wide>
      </Section>

      <Section title="Service">
        <Wide>
          <MetadataItem label="Service ID">
            <Copyable value={invocation.service_id} />
          </MetadataItem>
        </Wide>
        <MetadataItem label="Name">
          {invocation.service?.name ?? "—"}
        </MetadataItem>
        <MetadataItem label="Slug">
          {invocation.service?.slug ?? "—"}
        </MetadataItem>
        <Wide>
          <MetadataItem label="Provider ID">
            <Copyable value={invocation.provider_owner_id} />
          </MetadataItem>
        </Wide>
        <MetadataItem label="Provider">
          {invocation.provider?.name ?? "—"}
        </MetadataItem>
        <MetadataItem label="Published">
          {formatDateTime(invocation.service?.published_at ?? null)}
        </MetadataItem>
        <Wide>
          <MetadataItem label="Categories">
            {categoryLabels.length === 0 ? (
              "—"
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {categoryLabels.map((label) => (
                  <span
                    key={label}
                    className="rounded-full bg-fg/5 px-2 py-0.5 text-xs"
                  >
                    {label}
                  </span>
                ))}
              </div>
            )}
          </MetadataItem>
        </Wide>
      </Section>

      <Section title="Agent">
        <Wide>
          <MetadataItem label="Agent ID">
            <Copyable value={invocation.agent_id} />
          </MetadataItem>
        </Wide>
        <Wide>
          <MetadataItem label="Client name">
            {invocation.agent?.client_name ?? "—"}
          </MetadataItem>
        </Wide>
      </Section>

      <section className="border-t border-fg/5 py-5">
        <h3 className="mb-3 text-xs font-semibold text-fg/80">Log</h3>
        <div className="rounded-xl bg-fg/3 px-4 py-6 text-center">
          <p className="text-sm text-fg/70">Invocation logs are coming soon.</p>
          <p className="mt-1 text-xs text-fg/50">
            Step-by-step events for each request will show up here.
          </p>
        </div>
      </section>
    </>
  );
}

function DetailsSkeleton() {
  return (
    <div className="flex flex-col gap-6 pt-1">
      {[5, 2, 4].map((rows, i) => (
        <div key={i} className="flex flex-col gap-3">
          <Skeleton className="h-3 w-20" />
          <div className="grid grid-cols-2 gap-4">
            {Array.from({ length: rows }, (_, j) => (
              <div key={j} className="flex flex-col gap-1.5">
                <Skeleton className="h-2.5 w-16" />
                <Skeleton className="h-4 w-28" />
              </div>
            ))}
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
    body = <p className="text-sm text-red-600">Could not load this request.</p>;
  } else if (isPending || !data) {
    body = <DetailsSkeleton />;
  } else {
    body = <InvocationDetails invocation={data} />;
  }

  return (
    <SidePanel
      open={open}
      onClose={onClose}
      title="Request details"
      description={data ? formatDateTime(data.created_at) : undefined}
    >
      {body}
    </SidePanel>
  );
}
