import { serverClient } from "@/lib/supabase/server";
import { AgentsTable } from "./_components/agents-table";
import { CreateAgentDialog } from "./_components/create-agent-modal";

export default async function AgentsPage() {
  const supabase = await serverClient();

  // Read through RLS with the user session, not the admin client.
  const { data: agents, error } = await supabase
    .from("agents")
    .select(
      `id, name, category_scope, daily_credit_limit, per_call_credit_limit,
       revoked_at, created_at, created_by_user_id,
       agent_credentials ( id, display_prefix, credential_type, revoked_at ), 
       users ( first_name, last_name )`,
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
          <AgentsTable
            agents={agents.map((m) => ({
              ...m,
              users: m.users as unknown as {
                first_name: string;
                last_name: string;
              },
            }))}
          />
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
