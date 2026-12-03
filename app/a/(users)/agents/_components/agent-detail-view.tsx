"use client";

import { StickyHeaderHeight } from "@/app/_shared/components/sticky-header-height";
import { Badge } from "@/app/_shared/components/badge";
import { agentDetailQuery, serviceCategoriesQuery } from "@/lib/queries/agent";
import { AgentActionsMenu } from "./agent-actions-menu";
import { AgentMetadata } from "./agent-metadata";
import { AgentInvocations } from "./agent-invocations";
import { AgentDetailSkeleton } from "./agent-detail-skeleton";

export function AgentDetailView({ agentId }: { agentId: string }) {
  const { data: agent, isPending, isError } = agentDetailQuery(agentId);
  const { data: categories } = serviceCategoriesQuery();

  if (isPending) {
    return <AgentDetailSkeleton />;
  }

  if (isError || !agent) {
    return <p className="p-6 text-sm text-danger">Could not load agent.</p>;
  }

  return (
    <div className="px-6 pb-16 h-full overflow-y-auto flex flex-col">
      <div className="sticky top-0 z-50 bg-bg pt-3 pb-1 flex items-center justify-between gap-4">
        <StickyHeaderHeight />
        <div className="flex items-center gap-3 min-w-0">
          <h1 className="text-lg font-medium truncate">{agent.name}</h1>
          {agent.revoked_at && (
            <Badge tone="critical">Revoked</Badge>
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

      <AgentInvocations agentId={agent.id} agentName={agent.name} />
    </div>
  );
}
