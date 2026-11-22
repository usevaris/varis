import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Proves sendEmail maps its fields and errors onto the SDK, and that
// addSignupContact sends only the fields it has, never unsubscribed, and never
// throws or reports for a duplicate.
const fake = vi.hoisted(() => ({
  sent: [] as { payload: Record<string, unknown>; options: Record<string, unknown> }[],
  sendResult: { data: { id: "email_1" }, error: null } as unknown,
  created: [] as Record<string, unknown>[],
  result: { data: { id: "contact_1", object: "contact" }, error: null } as unknown,
  throws: null as unknown,
  reportError: vi.fn(),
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
    contacts = {
      create: async (payload: Record<string, unknown>) => {
        fake.created.push(payload);
        if (fake.throws) throw fake.throws;
        return fake.result;
      },
    };
  },
}));

vi.mock("@/lib/error-reporting", () => ({ reportError: fake.reportError }));

import { addSignupContact, sendEmail, SIGNUP_SEGMENT_ID } from "./resend";

const USER_ID = "3f2b6c1e-8a4d-4f7e-9b0a-1c2d3e4f5a6b";
const resendError = (statusCode: number, message: string) => ({
  data: null,
  error: { name: "validation_error", statusCode, message },
});

beforeEach(() => {
  vi.stubEnv("RESEND_API_KEY", "re_live_test");
  fake.sent = [];
  fake.sendResult = { data: { id: "email_1" }, error: null };
  fake.created = [];
  fake.result = { data: { id: "contact_1", object: "contact" }, error: null };
  fake.throws = null;
  fake.reportError.mockClear();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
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
      idempotencyKey: "skill-intake-ack:ada@example.test",
    });

    expect(result).toEqual({ ok: true, id: "email_1" });
    expect(fake.sent[0].payload).toEqual({
      ...EMAIL,
      to: ["ada@example.test"],
      replyTo: "support@usevaris.com",
    });
    expect(fake.sent[0].options).toMatchObject({
      idempotencyKey: "skill-intake-ack:ada@example.test",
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

describe("addSignupContact", () => {
  it("creates the contact with its names, in the sign-up segment", async () => {
    await addSignupContact({
      userId: USER_ID,
      email: "ada@example.test",
      firstName: "Ada",
      lastName: "Lovelace",
    });

    expect(fake.created).toEqual([
      {
        email: "ada@example.test",
        firstName: "Ada",
        lastName: "Lovelace",
        segments: [{ id: SIGNUP_SEGMENT_ID }],
      },
    ]);
    expect(fake.created[0]).not.toHaveProperty("unsubscribed");
    expect(fake.reportError).not.toHaveBeenCalled();
  });

  it("leaves out a missing or blank name rather than sending an empty string", async () => {
    await addSignupContact({
      userId: USER_ID,
      email: "ada@example.test",
      firstName: "Ada",
      lastName: null,
    });
    await addSignupContact({
      userId: USER_ID,
      email: "ada@example.test",
      firstName: "  ",
    });

    expect(fake.created[0]).toEqual({
      email: "ada@example.test",
      firstName: "Ada",
      segments: [{ id: SIGNUP_SEGMENT_ID }],
    });
    expect(fake.created[1]).toEqual({
      email: "ada@example.test",
      segments: [{ id: SIGNUP_SEGMENT_ID }],
    });
  });

  it("resolves on a Resend error, reporting the user ID and not the email", async () => {
    fake.result = resendError(500, "Internal error for ada@example.test");

    await expect(
      addSignupContact({ userId: USER_ID, email: "ada@example.test" }),
    ).resolves.toBeUndefined();

    expect(fake.reportError).toHaveBeenCalledTimes(1);
    const [error, context] = fake.reportError.mock.calls[0];
    expect(context).toEqual({ where: "email.add_signup_contact", userId: USER_ID });
    expect(String(error)).not.toContain("ada@example.test");
  });

  it("resolves when the SDK throws", async () => {
    fake.throws = new TypeError("fetch failed");

    await expect(
      addSignupContact({ userId: USER_ID, email: "ada@example.test" }),
    ).resolves.toBeUndefined();
    expect(fake.reportError).toHaveBeenCalledTimes(1);
  });

  it("treats a duplicate email as already added, without reporting", async () => {
    fake.result = resendError(409, "Contact already exists");
    await expect(
      addSignupContact({ userId: USER_ID, email: "ada@example.test" }),
    ).resolves.toBeUndefined();

    fake.result = resendError(422, "A contact with this email already exists.");
    await expect(
      addSignupContact({ userId: USER_ID, email: "ada@example.test" }),
    ).resolves.toBeUndefined();

    expect(fake.reportError).not.toHaveBeenCalled();
  });

  it("does nothing without an API key", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_stub");
    await addSignupContact({ userId: USER_ID, email: "ada@example.test" });
    expect(fake.created).toEqual([]);
  });
});
