import { beforeEach, describe, expect, it, vi } from "vitest";

const runJob = vi.hoisted(() => vi.fn());
const deferred = vi.hoisted(() => [] as (() => Promise<void>)[]);

vi.mock("./_lib/transfer-job", () => ({ runTransferJob: runJob }));
vi.mock("next/server", () => ({ after: (callback: () => Promise<void>) => deferred.push(callback) }));

import { GET } from "./route";

function call(authorization?: string) {
  return GET(
    new Request("http://localhost/api/jobs/provider-transfers", {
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

describe("GET /api/jobs/provider-transfers", () => {
  it.each([
    ["no header", undefined],
    ["the wrong secret", "Bearer not-the-secret"],
  ])("refuses %s without running", async (_label, header) => {
    const response = await call(header);

    expect(response.status).toBe(401);
    expect(deferred).toHaveLength(0);
    expect(runJob).not.toHaveBeenCalled();
  });

  it("accepts the scheduler's call at once and runs the transfers after the response", async () => {
    const response = await call("Bearer cron-secret-for-tests");

    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ ok: true, accepted: true });
    expect(runJob).not.toHaveBeenCalled();

    await deferred[0]();
    expect(runJob).toHaveBeenCalledTimes(1);
  });
});
