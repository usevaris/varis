import { beforeEach, describe, expect, it, vi } from "vitest";

// join_waitlist's rules are covered by supabase/tests/waitlist_test.sql. This
// proves the acknowledgement goes out once, to new sign-ups only, and that a
// failed send never fails the sign-up.
const fake = vi.hoisted(() => ({
  rpcArgs: null as unknown,
  rpcResult: { data: "joined" as unknown, error: null as unknown },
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

import { hashIp, joinWaitlist } from "./join";

const CONTEXT = { ip: "203.0.113.7" };

beforeEach(() => {
  fake.rpcArgs = null;
  fake.rpcResult = { data: "joined", error: null };
  fake.sent = [];
  fake.sendResult = { ok: true, id: "email_1" };
});

describe("joinWaitlist", () => {
  it("adds a new email, normalised, and acknowledges it once", async () => {
    expect(await joinWaitlist("  Ada@Example.test ", CONTEXT)).toEqual({ ok: true });
    expect(fake.rpcArgs).toEqual({
      arg_email: "ada@example.test",
      arg_ip_hash: hashIp("203.0.113.7"),
      arg_country_code: null,
      arg_region: null,
      arg_city: null,
    });
    expect(fake.sent).toHaveLength(1);
    expect(fake.sent[0]).toMatchObject({
      from: "Guxtin from Varis <gxtn@m.usevaris.com>",
      to: "ada@example.test",
      subject: "You're on the Varis waitlist",
      idempotencyKey: "waitlist-ack:ada@example.test",
    });
  });

  it("succeeds quietly for an email already listed, sending nothing", async () => {
    fake.rpcResult = { data: "already_listed", error: null };
    expect(await joinWaitlist("ada@example.test", CONTEXT)).toEqual({ ok: true });
    expect(fake.sent).toHaveLength(0);
  });

  it("still succeeds when the acknowledgement can't be sent", async () => {
    fake.sendResult = { ok: false, error: "RESEND_API_KEY is not set" };
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await joinWaitlist("ada@example.test", CONTEXT)).toEqual({ ok: true });
  });

  it("rejects junk without touching the database", async () => {
    const result = await joinWaitlist("not-an-email", CONTEXT);
    expect(result.ok).toBe(false);
    expect(fake.rpcArgs).toBeNull();
    expect(fake.sent).toHaveLength(0);
  });

  it("reports a database failure without detail", async () => {
    fake.rpcResult = { data: null, error: { code: "08006", message: "boom" } };
    vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await joinWaitlist("ada@example.test", CONTEXT);
    expect(result).toEqual({
      ok: false,
      error: "Couldn't add you to the list. Try again.",
    });
  });

  it("refuses a rate-limited sign-up, sending nothing", async () => {
    fake.rpcResult = { data: "rate_limited", error: null };
    const result = await joinWaitlist("ada@example.test", CONTEXT);
    expect(result.ok).toBe(false);
    expect(fake.sent).toHaveLength(0);
  });

  it("lists a sign-up past the send cap without acknowledging it", async () => {
    fake.rpcResult = { data: "joined_quiet", error: null };
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await joinWaitlist("ada@example.test", CONTEXT)).toEqual({ ok: true });
    expect(fake.sent).toHaveLength(0);
  });

  it("pretends to succeed for a filled honeypot, touching nothing", async () => {
    expect(
      await joinWaitlist("bot@example.test", { ...CONTEXT, honeypot: "Acme" }),
    ).toEqual({ ok: true });
    expect(fake.rpcArgs).toBeNull();
    expect(fake.sent).toHaveLength(0);
  });
});

describe("joinWaitlist location", () => {
  it("passes Vercel's location through, decoding the city", async () => {
    await joinWaitlist("ada@example.test", {
      ...CONTEXT,
      location: { countryCode: "CI", region: "AB", city: "Abidjan%20Plateau" },
    });
    expect(fake.rpcArgs).toMatchObject({
      arg_country_code: "CI",
      arg_region: "AB",
      arg_city: "Abidjan Plateau",
    });
  });

  it("keeps a city that isn't valid percent-encoding as sent", async () => {
    await joinWaitlist("ada@example.test", {
      ...CONTEXT,
      location: { city: "100%" },
    });
    expect(fake.rpcArgs).toMatchObject({ arg_city: "100%" });
  });
});

describe("hashIp", () => {
  it("is a 64-character hex HMAC, stable for one IP and distinct between two", () => {
    expect(hashIp("203.0.113.7")).toMatch(/^[0-9a-f]{64}$/);
    expect(hashIp("203.0.113.7")).toBe(hashIp("203.0.113.7"));
    expect(hashIp("203.0.113.7")).not.toBe(hashIp("203.0.113.8"));
  });
});
