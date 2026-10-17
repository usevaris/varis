import { beforeEach, describe, expect, it, vi } from "vitest";

const run = vi.hoisted(() => vi.fn());
const send = vi.hoisted(() => vi.fn());

vi.mock("./_lib/run-provider-transfers", () => ({ runProviderTransfers: run }));
vi.mock("@/lib/payments/stripe", () => ({ paymentAdapter: () => ({}) }));
vi.mock("@/lib/email/resend", () => ({ sendEmail: send }));

import { GET, runSummary } from "./route";

function call(authorization?: string) {
  return GET(
    new Request("http://localhost/api/jobs/provider-transfers", {
      headers: authorization ? { authorization } : {},
    }),
  );
}

const clean = {
  runStartedAt: "2026-11-01T06:00:00.000Z",
  cutoff: "2026-10-18T06:00:00.000Z",
  period: "2026-11-01",
  paid: [{ ownerId: "a", payoutId: "p", transferId: "tr_A", amountCents: 3_000 }],
  paidTotalCents: 3_000,
  skipped: [
    { ownerId: "b", reason: "below_minimum", transferableCents: 100 },
    { ownerId: "c", reason: "below_minimum", transferableCents: 200 },
    { ownerId: "d", reason: "not_verified", transferableCents: 9_000 },
  ],
  alreadyDone: [],
  failed: [],
  errors: [],
  insufficientBalance: null,
};

beforeEach(() => {
  process.env.CRON_SECRET = "cron-secret-for-tests";
  process.env.PLATFORM_ALERT_EMAIL = "alerts@test.usevaris.com";
  run.mockReset();
  run.mockResolvedValue(clean);
  send.mockReset();
  send.mockResolvedValue({ ok: true, id: "email" });
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("GET /api/jobs/provider-transfers", () => {
  it.each([
    ["no header", undefined],
    ["the wrong secret", "Bearer not-the-secret"],
  ])("refuses %s without running", async (_label, header) => {
    const response = await call(header);

    expect(response.status).toBe(401);
    expect(run).not.toHaveBeenCalled();
  });

  it("runs for Vercel's cron and mails nothing after a clean run", async () => {
    const response = await call("Bearer cron-secret-for-tests");

    expect(response.status).toBe(200);
    expect(run).toHaveBeenCalledTimes(1);
    expect(send).not.toHaveBeenCalled();
  });

  it("mails when the balance couldn't cover the run", async () => {
    run.mockResolvedValue({
      ...clean,
      paid: [],
      paidTotalCents: 0,
      insufficientBalance: { availableCents: 100, requiredCents: 3_000 },
    });

    const body = await (await call("Bearer cron-secret-for-tests")).json();

    expect(body.alerted).toBe(true);
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "alerts@test.usevaris.com",
        text: expect.stringContaining("Nothing was transferred"),
      }),
    );
  });
});

describe("runSummary", () => {
  it("counts paid owners and groups skipped owners by reason", () => {
    expect(runSummary(clean as Parameters<typeof runSummary>[0])).toMatchObject({
      paidCount: 1,
      paidTotalCents: 3_000,
      skippedByReason: { below_minimum: 2, not_verified: 1 },
    });
  });
});
