import { beforeEach, describe, expect, it, vi } from "vitest";

const reconcile = vi.hoisted(() => vi.fn());

vi.mock("./_lib/reconcile-top-ups", () => ({ reconcileTopUps: reconcile }));
vi.mock("@/lib/payments/stripe", () => ({ paymentAdapter: () => ({}) }));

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
  reconcile.mockReset();
  reconcile.mockResolvedValue({
    position: { equity_credits: 100, withdrawable_credits: 0 },
    flagged: [],
    uncredited: [],
    credited: [],
  });
});

describe("GET /api/jobs/reconcile-topups", () => {
  it.each([
    ["no header", undefined],
    ["the wrong secret", "Bearer not-the-secret"],
    ["the secret without Bearer", "cron-secret-for-tests"],
  ])("refuses %s without running", async (_label, header) => {
    const response = await call(header);

    expect(response.status).toBe(401);
    expect(reconcile).not.toHaveBeenCalled();
  });

  it("refuses everything when CRON_SECRET is unset", async () => {
    delete process.env.CRON_SECRET;
    const response = await call("Bearer ");

    expect(response.status).toBe(401);
    expect(reconcile).not.toHaveBeenCalled();
  });

  it("runs for Vercel's cron", async () => {
    const response = await call("Bearer cron-secret-for-tests");

    expect(response.status).toBe(200);
    expect(reconcile).toHaveBeenCalledTimes(1);
  });
});
