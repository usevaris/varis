import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Proves sendEmail maps its fields and errors onto the SDK.
const fake = vi.hoisted(() => ({
  sent: [] as { payload: Record<string, unknown>; options: Record<string, unknown> }[],
  sendResult: { data: { id: "email_1" }, error: null } as unknown,
  throws: null as unknown,
}));

vi.mock("resend", () => ({
  Resend: class {
    emails = {
      send: async (payload: Record<string, unknown>, options: Record<string, unknown>) => {
        fake.sent.push({ payload, options });
        if (fake.throws) throw fake.throws;
        return fake.sendResult;
      },
    };
  },
}));

import { sendEmail } from "./resend";

const resendError = (statusCode: number, message: string) => ({
  data: null,
  error: { name: "validation_error", statusCode, message },
});

beforeEach(() => {
  vi.stubEnv("RESEND_API_KEY", "re_live_test");
  fake.sent = [];
  fake.sendResult = { data: { id: "email_1" }, error: null };
  fake.throws = null;
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const EMAIL = {
  from: "Varis <hello@m.usevaris.com>",
  to: "ada@example.test",
  subject: "Hello",
  html: "<p>Hello</p>",
  text: "Hello",
};

describe("sendEmail", () => {
  it("sends through the SDK, with the idempotency key and a timeout", async () => {
    const result = await sendEmail({
      ...EMAIL,
      replyTo: "support@usevaris.com",
      idempotencyKey: "waitlist-ack:ada@example.test",
    });

    expect(result).toEqual({ ok: true, id: "email_1" });
    expect(fake.sent[0].payload).toEqual({
      ...EMAIL,
      to: ["ada@example.test"],
      replyTo: "support@usevaris.com",
    });
    expect(fake.sent[0].options).toMatchObject({
      idempotencyKey: "waitlist-ack:ada@example.test",
    });
    expect(fake.sent[0].options.signal).toBeInstanceOf(AbortSignal);
  });

  it("leaves out replyTo and the idempotency key when not given", async () => {
    await sendEmail(EMAIL);
    expect(fake.sent[0].payload).not.toHaveProperty("replyTo");
    expect(fake.sent[0].options).not.toHaveProperty("idempotencyKey");
  });

  it("returns an API error rather than throwing", async () => {
    fake.sendResult = resendError(422, "Invalid `from` field.");
    expect(await sendEmail(EMAIL)).toEqual({
      ok: false,
      error: "Resend answered 422: validation_error: Invalid `from` field.",
    });
  });

  it("returns a thrown error, such as a timeout", async () => {
    fake.throws = new DOMException("The operation timed out.", "TimeoutError");
    expect(await sendEmail(EMAIL)).toMatchObject({ ok: false });
  });

  it("doesn't send without an API key", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_stub");
    expect(await sendEmail(EMAIL)).toEqual({
      ok: false,
      error: "RESEND_API_KEY is not set",
    });
    expect(fake.sent).toEqual([]);
  });
});
