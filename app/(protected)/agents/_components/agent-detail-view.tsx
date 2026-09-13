"use client";

import {
  agentDetailQuery,
  agentRequestsQuery,
  serviceCategoriesQuery,
} from "@/lib/queries/agent";
import { AgentActionsMenu } from "./agent-actions-menu";
import { AgentMetadata } from "./agent-metadata";
import { AgentInvocations } from "./agent-invocations";
import { AgentDetailSkeleton } from "./agent-detail-skeleton";

export function AgentDetailView({ agentId }: { agentId: string }) {
  const { data: agent, isPending, isError } = agentDetailQuery(agentId);
  const { data: categories } = serviceCategoriesQuery();
  // Mounts the polling subscription now so it's ready ahead of the
  // requests table landing — see fetchAgentRequests in lib/queries/agent.ts.
  agentRequestsQuery(agentId);

  if (isPending) {
    return <AgentDetailSkeleton />;
  }

  if (isError || !agent) {
    return <p className="p-6 text-sm text-red-600">Could not load agent.</p>;
  }

  return (
    <div className="px-6 h-full flex flex-col">
      <div className="py-3 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <h1 className="text-lg font-semibold truncate">{agent.name}</h1>
          {agent.revoked_at && (
            <span className="shrink-0 rounded-full bg-fg/8 px-2 py-1 text-fg/80 text-xs">
              Revoked
            </span>
          )}
        </div>

        <AgentActionsMenu
          agentId={agent.id}
          dailyCreditLimit={agent.daily_credit_limit}
          perCallCreditLimit={agent.per_call_credit_limit}
          categoryScope={agent.category_scope}
          selectedCategorySlugs={agent.agent_categories.map(
            (c) => c.category_slug,
          )}
          allCategories={categories ?? []}
          revoked={agent.revoked_at !== null}
        />
      </div>

      <AgentMetadata
        agent={{
          id: agent.id,
          clientName: agent.client_name,
          clientId: agent.client_id,
          dailyCreditLimit: agent.daily_credit_limit,
          perCallCreditLimit: agent.per_call_credit_limit,
          addedBy: agent.users,
          categoryScope: agent.category_scope,
          categoryLabels: agent.agent_categories
            .map((c) =>
              categories?.find((cat) => cat.slug === c.category_slug)?.label
            )
            .filter((label): label is string => Boolean(label)),
          revokedAt: agent.revoked_at,
          createdAt: agent.created_at,
        }}
        credentials={agent.credentials}
      />

      <AgentInvocations agentName={agent.name} />
    </div>
  );
}
