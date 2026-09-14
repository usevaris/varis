// Requests aren't tracked yet, so this is a stub: the empty state, ready for
// a paginated table once invocation logging exists. Expect a lot of rows per
// service, so pagination is a hard requirement whenever this is built out.
export function ServiceRequests({ serviceName }: { serviceName: string }) {
  return (
    <div className="flex flex-col pt-4">
      <h2 className="text-sm font-semibold text-fg mb-3">Requests</h2>
      <div className="w-full flex flex-col gap-2 overflow-hidden">
        <p className="text-sm text-fg/60">
          No requests made against this service yet.
        </p>

        {
          /* <div className="waitlist-arc shadow-sm max-w-md w-full flex flex-col gap-2 mb-6 self-end p-4 rounded-2xl">
          <p className="text-sm font-semibold">About Requests</p>
          <p className="text-xs text-fg/70">
            Agents find and invoke your services on Varis. Each invocation is
            called a Request.
          </p>
          <p className="text-xs text-fg/70">
            You can track all the requests made against {serviceName}{" "}
            here. For now, this service has received no requests.
          </p>
        </div> */
        }
      </div>
    </div>
  );
}
