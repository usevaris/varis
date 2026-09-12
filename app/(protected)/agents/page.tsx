import { serverClient } from "@/lib/supabase/server";
import { CreateAgentDialog } from "./_components/create-agent-modal";

export default async function ApiKeysPage() {
  const supabase = await serverClient();

  // Read through RLS with the user session, not the admin client.
  const { data: agents, error } = await supabase
    .from("agents")
    .select(
      `id, name, category_scope, daily_credit_limit, per_call_credit_limit,
       revoked_at, created_at,
       agent_credentials ( id, display_prefix, credential_type, revoked_at )`,
    )
    .order("created_at", { ascending: false });

  if (error) {
    return <p className="p-6 text-sm text-red-600">Could not load agents.</p>;
  }

  return (
    <div className="px-6">
      <div className="mb-6 py-4 flex items-center justify-between">
        <h1 className="text-xl font-semibold">Agents</h1>
        <CreateAgentDialog />
      </div>

      {agents.length === 0
        ? (
          <p className="text-sm text-neutral-500">
            No agents yet. Create one to get a key.
          </p>
        )
        : (
          <ul className="divide-y rounded-lg border">
            {agents.map((agent) => (
              <li key={agent.id} className="flex items-center gap-4 p-4">
                <div className="flex-1">
                  <p className="font-medium">{agent.name}</p>
                  <p className="font-mono text-xs text-neutral-500">
                    {agent.agent_credentials[0]?.display_prefix ?? "no key"}…
                  </p>
                </div>
                <div className="text-right text-xs text-neutral-500">
                  <p>
                    {agent.per_call_credit_limit === null
                      ? "No per-call limit"
                      : `${agent.per_call_credit_limit} credits per call`}
                  </p>
                  <p>
                    {agent.daily_credit_limit === null
                      ? "No daily limit"
                      : `${agent.daily_credit_limit} credits per day`}
                  </p>
                </div>
                {agent.revoked_at && (
                  <span className="rounded bg-neutral-100 px-2 py-1 text-xs">
                    Revoked
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
    </div>
  );
}
