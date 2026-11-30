import { beforeEach, describe, expect, it, vi } from "vitest";

const runJob = vi.hoisted(() => vi.fn());
const deferred = vi.hoisted(() => [] as (() => Promise<void>)[]);

vi.mock("./_lib/reconcile-job", () => ({ runReconcileJob: runJob }));
vi.mock("next/server", () => ({ after: (callback: () => Promise<void>) => deferred.push(callback) }));

import { GET } from "./route";

function call(authorization?: string) {
  return GET(
    new Request("http://localhost/api/jobs/reconcile-topups", {
      headers: authorization ? { authorization } : {},
    }),
  );
}

beforeEach(() => {
  process.env.CRON_SECRET = "cron-secret-for-tests";
  runJob.mockReset();
  runJob.mockResolvedValue({ report: {}, alerted: false });
  deferred.length = 0;
});

describe("GET /api/jobs/reconcile-topups", () => {
  it.each([
    ["no header", undefined],
    ["the wrong secret", "Bearer not-the-secret"],
  ])("refuses %s without running", async (_label, header) => {
    const response = await call(header);

    expect(response.status).toBe(401);
    expect(deferred).toHaveLength(0);
    expect(runJob).not.toHaveBeenCalled();
  });

  it("refuses everything when CRON_SECRET is unset", async () => {
    delete process.env.CRON_SECRET;
    const response = await call("Bearer ");

    expect(response.status).toBe(401);
    expect(deferred).toHaveLength(0);
  });

  it("accepts the scheduler's call at once and reconciles after the response", async () => {
    const response = await call("Bearer cron-secret-for-tests");

    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ ok: true, accepted: true });
    expect(runJob).not.toHaveBeenCalled();

    await deferred[0]();
    expect(runJob).toHaveBeenCalledTimes(1);
  });
});
