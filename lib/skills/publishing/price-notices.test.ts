import { beforeEach, describe, expect, it, vi } from "vitest";

// The database's recipients and the email queue as fakes. This proves which
// skills are announced, to whom, and that a failure never fails the publish.
const fake = vi.hoisted(() => ({
  recipients: [] as Record<string, unknown>[],
  rpcError: null as null | { code: string },
  rpcCalls: [] as Record<string, unknown>[],
  queued: [] as { to: string; idempotencyKey: string }[],
  reported: 0,
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/error-reporting", () => ({ reportError: () => (fake.reported += 1) }));
vi.mock("@/lib/email/queue", () => ({
  queueEmail: async (email: { to: string; idempotencyKey: string }) => {
    fake.queued.push(email);
    return { ok: true, messageId: 1 };
  },
}));
vi.mock("@/lib/supabase/admin", () => ({
  adminClient: () => ({
    rpc: async (_name: string, args: Record<string, unknown>) => {
      fake.rpcCalls.push(args);
      return fake.rpcError ? { data: null, error: fake.rpcError } : { data: fake.recipients, error: null };
    },
  }),
}));

const { notifyPriceChanges } = await import("./price-notices");
type Report = Parameters<typeof notifyPriceChanges>[0];

const report = (priceChange?: { skillId: string; fromCredits: number; toCredits: number }): Report => ({
  skills: [
    { name: "notes", folder: "notes", outcome: { kind: "listing_updated" }, notices: [], priceChange },
    { name: "drafts", folder: "drafts", outcome: { kind: "unchanged" }, notices: [] },
  ],
  deprecated: [],
  warnings: [],
});

beforeEach(() => {
  fake.recipients = [{
    user_id: "u-grace",
    email: "grace@example.test",
    workspace_name: "Grace's workspace",
    handle: "ada/notes",
    agent_names: ["Laptop"],
    from_charge_credits: 51_250,
    to_charge_credits: 61_500,
    changed_at: "2026-12-03T10:00:00Z",
  }];
  fake.rpcError = null;
  fake.rpcCalls = [];
  fake.queued = [];
  fake.reported = 0;
});

describe("notifyPriceChanges", () => {
  it("emails each person whose agents have a repriced skill, once per change", async () => {
    await notifyPriceChanges(report({ skillId: "var_skll_notes000000001", fromCredits: 50_000, toCredits: 60_000 }), "o");
    expect(fake.rpcCalls).toEqual([
      { arg_skill_id: "var_skll_notes000000001", arg_from_credits: 50_000, arg_to_credits: 60_000 },
    ]);
    expect(fake.queued).toEqual([
      expect.objectContaining({
        to: "grace@example.test",
        idempotencyKey: `skill-price-var_skll_notes000000001-${Date.parse("2026-12-03T10:00:00Z")}-u-grace`,
      }),
    ]);
  });

  it("does nothing when no price changed", async () => {
    await notifyPriceChanges(report(), "o");
    expect(fake.rpcCalls).toEqual([]);
    expect(fake.queued).toEqual([]);
  });

  it("reports a failure instead of failing the publish", async () => {
    fake.rpcError = { code: "XX000" };
    await expect(
      notifyPriceChanges(report({ skillId: "var_skll_notes000000001", fromCredits: 0, toCredits: 1 }), "o"),
    ).resolves.toBeUndefined();
    expect(fake.reported).toBe(1);
  });
});
