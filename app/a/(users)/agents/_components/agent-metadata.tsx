"use client";

import { DateTime } from "@/app/_shared/components/date-time";
import { useState } from "react";
import { Modal } from "@/app/_shared/components/modal";
import {
  CopyableText,
  MetadataItem,
} from "@/app/_shared/components/metadata-item";
import type { AgentCredentialRow } from "@/lib/queries/agent";
import { formatClientHost } from "@/lib/format";
import { formatFullName } from "@/lib/format";

export interface AgentMetadataDetail {
  id: string;
  clientName: string | null;
  clientId: string | null;
  dailyCreditLimit: number | null;
  perCallCreditLimit: number | null;
  addedBy: { first_name: string | null; last_name: string | null } | null;
  categoryScope: "all" | "listed";
  categoryLabels: string[];
  revokedAt: string | null;
  createdAt: string;
}

function formatCredits(value: number | null): string {
  return value === null ? "Unlimited" : `${value.toLocaleString()} credits`;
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

  const addedByName = (agent.addedBy &&
    formatFullName(agent.addedBy.first_name, agent.addedBy.last_name)) ||
    "Unknown";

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
      <MetadataItem label="Added">
        <DateTime value={agent.createdAt} />
      </MetadataItem>
      <MetadataItem label="Added by">{addedByName}</MetadataItem>
      <MetadataItem label="Categories">{categoryText}</MetadataItem>
      <MetadataItem label="Client">
        {agent.clientId
          ? (
            <div className="flex flex-col">
              <span>
                {agent.clientName ?? "Unnamed client"}{" "}
                <span className="text-fg/60">
                  ({formatClientHost(agent.clientId)})
                </span>
              </span>
              <span className="text-xs text-fg/60">
                Connected through OAuth
              </span>
            </div>
          )
          : "—"}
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
        <DateTime value={agent.revokedAt} />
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
        <div className="max-w-2xl w-full shrink-0 border border-line bg-bg p-4">
          <h2 className="text-md font-medium">Issued credentials</h2>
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
                    <span className="shrink-0 bg-fg/8 px-2 py-1 text-xs">
                      Revoked
                    </span>
                  )
                  : (
                    <span className="shrink-0 text-xs text-success">
                      Active
                    </span>
                  )}
                <p className="text-xs text-fg/70 ml-auto">
                  <DateTime value={credential.created_at} />
                  {credential.last_used_at &&
                    (
                      <>
                        {" · last used "}
                        <DateTime value={credential.last_used_at} inline />
                      </>
                    )}
                </p>
              </div>
            ))}
          </div>
        </div>
      </Modal>
    </div>
  );
}
