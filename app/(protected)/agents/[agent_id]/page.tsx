import { AgentDetailView } from "../_components/agent-detail-view";

export default async function AgentDetailPage({
  params,
}: {
  params: Promise<{ agent_id: string }>;
}) {
  const { agent_id } = await params;

  // No server-side fetch here on purpose: the client component below reads
  // through tanstack query, so a cached visit renders instantly instead of
  // waiting on a fresh SSR round-trip.
  return <AgentDetailView agentId={agent_id} />;
}
