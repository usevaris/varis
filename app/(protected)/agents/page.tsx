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
    <div className="px-6 h-full flex flex-col">
      <div className="py-3 flex items-center justify-between">
        <h1 className="text-xl font-semibold">Agents</h1>
        <CreateAgentDialog isEmpty={agents.length === 0} />
      </div>

      {agents.length === 0
        ? <EmptyState />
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

function EmptyState() {
  return (
    <div className="h-full w-full flex flex-col gap-2 justify-between">
      <p className="text-sm text-fg/70">No agents connected.</p>
      <div className="waitlist-arc shadow-sm max-w-md w-full flex flex-col gap-2 mb-6 self-end p-4 rounded-2xl">
        <p className="text-sm font-semibold">About Agents</p>
        <p className="text-xs text-fg/70">
          Agents find and invoke services they need to execute tasks for you.
          This includes accessing data, tools, skills, compute, and others not
          publicly accessible.
        </p>
        <p className="text-xs text-fg/70">
          Connect your AI client using the Varis MCP connector directly from
          Claude, ChatGPT, and others. To connect headless agents, create an
          agent key.
        </p>
      </div>
    </div>
  );
}
