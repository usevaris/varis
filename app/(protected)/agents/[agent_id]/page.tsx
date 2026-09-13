import { notFound } from "next/navigation";
import { serverClient } from "@/lib/supabase/server";
import { AgentActionsMenu } from "../_components/agent-actions-menu";
import { AgentMetadata } from "../_components/agent-metadata";
import { AgentInvocations } from "../_components/agent-invocations";

export default async function AgentDetailPage({
  params,
}: {
  params: Promise<{ agent_id: string }>;
}) {
  const { agent_id } = await params;
  const supabase = await serverClient();

  const { data: agent, error } = await supabase
    .from("agents")
    // client_name/client_id are read straight off agents — they're moving
    // here from agent_credentials, so this select gets ahead of that
    // migration rather than reading them off the credential.
    .select(
      `id, name, client_name, client_id, category_scope, daily_credit_limit,
       per_call_credit_limit, revoked_at, created_at, created_by_user_id,
       users ( first_name, last_name ),
       agent_categories ( category_slug )`,
    )
    .eq("id", agent_id)
    .maybeSingle();

  if (error) {
    return <p className="p-6 text-sm text-red-600">Could not load agent.</p>;
  }

  if (!agent) {
    notFound();
  }

  const [{ data: credentials }, { data: categories }] = await Promise.all([
    supabase
      .from("agent_credentials")
      .select(
        "id, display_prefix, credential_type, revoked_at, created_at, last_used_at, expires_at",
      )
      .eq("agent_id", agent_id)
      .order("created_at", { ascending: false }),
    supabase
      .from("service_categories")
      .select("slug, label")
      .order("sort_order", { ascending: true }),
  ]);

  return (
    <div className="px-6 h-full flex flex-col">
      <div className="py-3 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <h1 className="text-xl font-semibold truncate">{agent.name}</h1>
          {agent.revoked_at && (
            <span className="shrink-0 rounded bg-fg/8 px-2 py-1 text-xs">
              Revoked
            </span>
          )}
        </div>

        <AgentActionsMenu
          agentId={agent.id}
          dailyCreditLimit={agent.daily_credit_limit}
          perCallCreditLimit={agent.per_call_credit_limit}
          categoryScope={agent.category_scope as "all" | "listed"}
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
          addedBy: agent.users as unknown as
            | { first_name: string; last_name: string }
            | null,
          categoryScope: agent.category_scope as "all" | "listed",
          categoryLabels: agent.agent_categories
            .map((c) =>
              categories?.find((cat) => cat.slug === c.category_slug)?.label
            )
            .filter((label): label is string => Boolean(label)),
          revokedAt: agent.revoked_at,
          createdAt: agent.created_at,
        }}
        credentials={credentials ?? []}
      />

      <AgentInvocations />
    </div>
  );
}
