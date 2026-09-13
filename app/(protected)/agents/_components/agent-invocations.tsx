// Requests aren't tracked yet, so this is a stub: the empty state, ready for
// a paginated table once invocation logging exists. Expect a lot of rows per
// agent, so pagination is a hard requirement whenever this is built out.
export function AgentInvocations() {
  return (
    <div className="flex-1 flex flex-col py-4 min-h-0">
      <h2 className="text-sm font-medium text-fg/70 mb-3">Requests</h2>
      <div className="flex-1 flex items-center justify-center rounded-2xl border border-dashed border-fg/10">
        <p className="text-sm text-fg/50">No requests made by this agent.</p>
      </div>
    </div>
  );
}
