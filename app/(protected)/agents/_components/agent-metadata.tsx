"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import { Modal } from "@/app/_shared/components/modal";
import type { AgentCredentialRow } from "@/lib/queries/agent";

const COPIED_TIMEOUT_MS = 1500;

export interface AgentMetadataDetail {
  id: string;
  clientName: string | null;
  clientId: string | null;
  dailyCreditLimit: number | null;
  perCallCreditLimit: number | null;
  addedBy: { first_name: string; last_name: string } | null;
  categoryScope: "all" | "listed";
  categoryLabels: string[];
  revokedAt: string | null;
  createdAt: string;
}

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function formatCredits(value: number | null): string {
  return value === null ? "Unlimited" : `${value.toLocaleString()} credits`;
}

/** Click-to-copy text with a small "Copied" bubble that fades in above it. */
function CopyableText({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, []);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      return;
    }

    setCopied(true);
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    timeoutRef.current = setTimeout(() => setCopied(false), COPIED_TIMEOUT_MS);
  }

  return (
    // The tooltip is an absolutely-positioned sibling of the truncating
    // button, not a child of it — nesting it inside would clip it, since the
    // button needs overflow-hidden for its own text ellipsis.
    <span className="relative block max-w-full">
      <span
        aria-hidden={!copied}
        className={`pointer-events-none absolute bottom-full left-0 mb-1 whitespace-nowrap rounded-md bg-fg px-1.5 py-0.5 text-[11px] font-medium text-bg transition-all duration-200 ${
          copied ? "translate-y-0 opacity-100" : "translate-y-0.5 opacity-0"
        }`}
      >
        Copied
      </span>
      <button
        type="button"
        onClick={handleCopy}
        className="block max-w-full cursor-pointer truncate text-left hover:text-fg/90"
      >
        {value}
      </button>
    </span>
  );
}

function MetadataItem({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    // No overflow-hidden here: CopyableText's "Copied" bubble is absolutely
    // positioned and needs to escape this box, not be clipped by it. Plain
    // text values wrap instead of ellipsis-truncating, which is fine at this
    // width.
    <div className="flex flex-col gap-1 min-w-0">
      <p className="text-xs text-fg/60">{label}</p>
      <div className="text-sm text-fg">{children}</div>
    </div>
  );
}

export function AgentMetadata({
  agent,
  credentials,
}: {
  agent: AgentMetadataDetail;
  credentials: AgentCredentialRow[];
}) {
  const [credentialsOpen, setCredentialsOpen] = useState(false);
  const mostRecent = credentials[0];

  const addedByName = agent.addedBy
    ? `${agent.addedBy.first_name} ${agent.addedBy.last_name}`
    : "Unknown";

  const categoryText = agent.categoryScope === "all"
    ? "All categories"
    : agent.categoryLabels.length > 0
    ? agent.categoryLabels.join(", ")
    : "None selected";

  return (
    <div className="grid grid-cols-1 gap-x-10 gap-y-6 py-4 my-2 sm:grid-cols-4">
      <MetadataItem label="Agent ID">
        <CopyableText value={agent.id} />
      </MetadataItem>
      <MetadataItem label="Added">{formatDate(agent.createdAt)}</MetadataItem>
      <MetadataItem label="Added by">{addedByName}</MetadataItem>
      <MetadataItem label="Categories">{categoryText}</MetadataItem>
      <MetadataItem label="Client">
        {agent.clientName ?? "—"}
      </MetadataItem>
      <MetadataItem label="Client ID">
        {agent.clientId ? <CopyableText value={agent.clientId} /> : "—"}
      </MetadataItem>
      <MetadataItem label="Daily Limit">
        {formatCredits(agent.dailyCreditLimit)}
      </MetadataItem>
      <MetadataItem label="Per Request Limit">
        {formatCredits(agent.perCallCreditLimit)}
      </MetadataItem>

      <MetadataItem label="Revoked at">
        {agent.revokedAt ? formatDate(agent.revokedAt) : "—"}
      </MetadataItem>

      <MetadataItem label="Last Credential ID">
        <div className="flex items-center gap-2">
          <span className="truncate">{mostRecent?.id ?? "No credentials"}</span>
          {credentials.length > 0 && (
            <button
              type="button"
              onClick={() => setCredentialsOpen(true)}
              className="shrink-0 text-xs text-fg/60 underline hover:text-fg"
            >
              see all
            </button>
          )}
        </div>
      </MetadataItem>

      <Modal open={credentialsOpen} onClose={() => setCredentialsOpen(false)}>
        <div className="max-w-2xl w-full shrink-0 rounded-3xl border border-fg/8 bg-bg p-4 shadow-xl">
          <h2 className="text-md font-semibold">Issued credentials</h2>
          <div className="mt-4 max-h-96 overflow-y-auto divide-y divide-fg/5">
            {credentials.map((credential) => (
              <div
                key={credential.id}
                className="flex items-center gap-4 py-2.5 text-sm"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium">{credential.id}</p>
                </div>
                {credential.revoked_at
                  ? (
                    <span className="shrink-0 rounded bg-fg/8 px-2 py-1 text-xs">
                      Revoked
                    </span>
                  )
                  : (
                    <span className="shrink-0 rounded text-xs text-emerald-600">
                      Active
                    </span>
                  )}
                <p className="text-xs text-fg/70 ml-auto">
                  {formatDate(credential.created_at)}
                  {credential.last_used_at &&
                    ` · last used ${formatDate(credential.last_used_at)}`}
                </p>
              </div>
            ))}
          </div>
        </div>
      </Modal>
    </div>
  );
}
