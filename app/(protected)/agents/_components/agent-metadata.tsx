"use client";

import { type ReactNode, useState } from "react";
import { Modal } from "@/app/_shared/components/modal";

export interface AgentCredentialRow {
  id: string;
  display_prefix: string | null;
  credential_type: string;
  revoked_at: string | null;
  created_at: string;
  last_used_at: string | null;
  expires_at: string | null;
}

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

function MetadataItem({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1 min-w-0">
      <p className="text-xs text-fg/50">{label}</p>
      <div className="text-sm text-fg truncate">{children}</div>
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
    <div className="flex flex-wrap gap-x-8 gap-y-4 py-4 border-y border-fg/8">
      <MetadataItem label="Agent Client">
        {agent.clientName ?? "—"}
      </MetadataItem>
      <MetadataItem label="Client ID">
        {agent.clientId ?? "—"}
      </MetadataItem>
      <MetadataItem label="Daily Limit">
        {formatCredits(agent.dailyCreditLimit)}
      </MetadataItem>
      <MetadataItem label="Per Request Limit">
        {formatCredits(agent.perCallCreditLimit)}
      </MetadataItem>
      <MetadataItem label="Added by">{addedByName}</MetadataItem>
      <MetadataItem label="Categories">{categoryText}</MetadataItem>
      <MetadataItem label="Revoked at">
        {agent.revokedAt ? formatDate(agent.revokedAt) : "—"}
      </MetadataItem>
      <MetadataItem label="Added">{formatDate(agent.createdAt)}</MetadataItem>
      <MetadataItem label="Agent ID">{agent.id}</MetadataItem>
      <MetadataItem label="Recent Credential ID">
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
        <div className="max-w-2xl w-full shrink-0 rounded-3xl border border-fg/8 bg-bg p-6 shadow-xl">
          <h2 className="text-lg font-semibold">Issued credentials</h2>
          <div className="mt-4 max-h-96 overflow-y-auto divide-y divide-fg/5">
            {credentials.map((credential) => (
              <div
                key={credential.id}
                className="flex items-center justify-between gap-4 py-3 text-sm"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium">{credential.id}</p>
                  <p className="text-xs text-fg/50">
                    {credential.credential_type === "key" ? "API key" : "OAuth"}
                    {credential.display_prefix
                      ? ` · ${credential.display_prefix}…`
                      : ""} · issued {formatDate(credential.created_at)}
                    {credential.last_used_at &&
                      ` · last used ${formatDate(credential.last_used_at)}`}
                  </p>
                </div>
                {credential.revoked_at
                  ? (
                    <span className="shrink-0 rounded bg-fg/8 px-2 py-1 text-xs">
                      Revoked
                    </span>
                  )
                  : (
                    <span className="shrink-0 rounded bg-emerald-500/10 px-2 py-1 text-xs text-emerald-600">
                      Active
                    </span>
                  )}
              </div>
            ))}
          </div>
        </div>
      </Modal>
    </div>
  );
}
