import { beforeEach, describe, expect, it, vi } from "vitest";

// join_waitlist's rules are covered by supabase/tests/waitlist_test.sql. This
// proves the acknowledgement goes out once, to new sign-ups only, and that a
// failed send never fails the sign-up.
const fake = vi.hoisted(() => ({
  rpcArgs: null as unknown,
  rpcResult: { data: true as unknown, error: null as unknown },
  sent: [] as Record<string, unknown>[],
  sendResult: { ok: true, id: "email_1" } as { ok: boolean; id?: string; error?: string },
}));

vi.mock("@/lib/supabase/admin", () => ({
  adminClient: () => ({
    rpc: async (_name: string, args: unknown) => {
      fake.rpcArgs = args;
      return fake.rpcResult;
    },
  }),
}));

vi.mock("@/lib/email/resend", () => ({
  sendEmail: async (email: Record<string, unknown>) => {
    fake.sent.push(email);
    return fake.sendResult;
  },
}));

import { joinWaitlist } from "./join";

beforeEach(() => {
  fake.rpcArgs = null;
  fake.rpcResult = { data: true, error: null };
  fake.sent = [];
  fake.sendResult = { ok: true, id: "email_1" };
});

describe("joinWaitlist", () => {
  it("adds a new email, normalised, and acknowledges it once", async () => {
    expect(await joinWaitlist("  Ada@Example.test ")).toEqual({ ok: true });
    expect(fake.rpcArgs).toEqual({ arg_email: "ada@example.test" });
    expect(fake.sent).toHaveLength(1);
    expect(fake.sent[0]).toMatchObject({
      from: "Guxtin from Varis <gxtn@m.varis.my>",
      to: "ada@example.test",
      subject: "You're on the Varis waitlist",
      idempotencyKey: "waitlist-ack:ada@example.test",
    });
  });

  it("succeeds quietly for an email already listed, sending nothing", async () => {
    fake.rpcResult = { data: false, error: null };
    expect(await joinWaitlist("ada@example.test")).toEqual({ ok: true });
    expect(fake.sent).toHaveLength(0);
  });

  it("still succeeds when the acknowledgement can't be sent", async () => {
    fake.sendResult = { ok: false, error: "RESEND_API_KEY is not set" };
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await joinWaitlist("ada@example.test")).toEqual({ ok: true });
  });

  it("rejects junk without touching the database", async () => {
    const result = await joinWaitlist("not-an-email");
    expect(result.ok).toBe(false);
    expect(fake.rpcArgs).toBeNull();
    expect(fake.sent).toHaveLength(0);
  });

  it("reports a database failure without detail", async () => {
    fake.rpcResult = { data: null, error: { code: "08006", message: "boom" } };
    vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await joinWaitlist("ada@example.test");
    expect(result).toEqual({
      ok: false,
      error: "Couldn't add you to the list. Try again.",
    });
  });
});
