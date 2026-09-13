// Requests aren't tracked yet, so this is a stub: the empty state, ready for
// a paginated table once invocation logging exists. Expect a lot of rows per
// agent, so pagination is a hard requirement whenever this is built out.
export function AgentInvocations({ agentName }: { agentName: string }) {
  return (
    <div className="flex-1 flex flex-col pt-4 min-h-0">
      <h2 className="text-sm font-medium text-fg mb-3">Requests</h2>
      <div className="flex-1 h-full w-full flex flex-col gap-2 justify-between">
        <p className="text-sm text-fg/60">No requests made by this agent.</p>

        <div className="waitlist-arc shadow-sm max-w-md w-full flex flex-col gap-2 mb-6 self-end p-4 rounded-2xl">
          <p className="text-sm font-semibold">About Requests</p>
          <p className="text-xs text-fg/70">
            Your agents find services on Varis and interact with these services
            to complete tasks for you. These interactions are called Requests.
          </p>
          <p className="text-xs text-fg/70">
            You can track all the requests made by {agentName}{" "}
            here. For now, this agent has made no request.
          </p>
        </div>
      </div>
    </div>
  );
}
