import { beforeEach, describe, expect, it, vi } from "vitest";

const deferred = vi.hoisted(() => [] as (() => Promise<void>)[]);
const report = vi.hoisted(() => vi.fn());

vi.mock("next/server", () => ({ after: (callback: () => Promise<void>) => deferred.push(callback) }));
vi.mock("@/lib/error-reporting", () => ({ reportError: report }));

import { acceptJob } from "./accept-job";

beforeEach(() => {
  deferred.length = 0;
  report.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("acceptJob", () => {
  it("answers 202 before the work runs", async () => {
    const work = vi.fn(async () => {});
    const response = acceptJob("demo", work);

    expect(response.status).toBe(202);
    expect(work).not.toHaveBeenCalled();
    await deferred[0]();
    expect(work).toHaveBeenCalledTimes(1);
  });

  it("reports a crashing job to Sentry instead of throwing", async () => {
    acceptJob("demo", async () => {
      throw new Error("boom");
    });

    await expect(deferred[0]()).resolves.toBeUndefined();
    expect(report).toHaveBeenCalledWith(expect.any(Error), { where: "demo.run_failed" });
  });
});
