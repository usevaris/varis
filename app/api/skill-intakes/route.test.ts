import { beforeEach, describe, expect, it, vi } from "vitest";

// submit_skill_intake's rules are covered by supabase/tests/skill_intake_test.sql
// and the field rules by lib/skill-intake/validate.test.ts. This proves the
// route limits, honours the honeypot, passes UTM tags through, sends the
// acknowledgement once on a new email only, and never fails a recorded intake
// over an email.
const fake = vi.hoisted(() => ({
  rpcCalls: [] as { name: string; args: Record<string, unknown> }[],
  rpcResult: { data: "created" as unknown, error: null as unknown },
  sent: [] as Record<string, unknown>[],
  sendResult: { ok: true, id: "email_1" } as { ok: boolean; id?: string; error?: string },
  /** Limits to refuse by name, on top of the shared fake's all-or-nothing switch. */
  refusedLimits: [] as string[],
}));

vi.mock("@/lib/supabase/admin", () => ({
  adminClient: () => ({
    rpc: async (name: string, args: Record<string, unknown>) => {
      fake.rpcCalls.push({ name, args });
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

vi.mock("@/lib/error-reporting", () => ({ reportError: () => {} }));

vi.mock("@/lib/rate-limit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rate-limit")>()),
  hitRateLimit: async (name: never, subject: string) => {
    const { fakeHitRateLimit } = await import("@/test/fake-rate-limit");
    const result = await fakeHitRateLimit(name, subject);
    return fake.refusedLimits.includes(name)
      ? { allowed: false, retryAfterSeconds: 30 }
      : result;
  },
}));

import { POST } from "./route";
import { rateLimit, resetRateLimit } from "@/test/fake-rate-limit";
import { SKILL_INTAKE_ERRORS } from "@/lib/skill-intake/validate";

const VALID = {
  name: "Ada Lovelace",
  email: "Ada@Example.test",
  charge_intent: "yes",
  github_url: "github.com/ada/skills/",
  website: "",
};

function submit(body: unknown, headers: Record<string, string> = {}) {
  return POST(
    new Request("http://localhost/api/skill-intakes", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
}

beforeEach(() => {
  resetRateLimit();
  fake.rpcCalls = [];
  fake.rpcResult = { data: "created", error: null };
  fake.sent = [];
  fake.sendResult = { ok: true, id: "email_1" };
  fake.refusedLimits = [];
});

describe("POST /api/skill-intakes", () => {
  it("records a new intake, cleaned, and acknowledges it once", async () => {
    const res = await submit(VALID);
    expect(res.status).toBe(200);
    expect(res.headers.get("X-Varis-Request-Id")).toMatch(/^var_req_/);

    expect(fake.rpcCalls).toEqual([
      {
        name: "submit_skill_intake",
        args: {
          arg_email: "ada@example.test",
          arg_name: "Ada Lovelace",
          arg_charge_intent: "yes",
          arg_github_url: "https://github.com/ada",
          arg_utm_source: null,
          arg_utm_medium: null,
          arg_utm_campaign: null,
        },
      },
    ]);

    expect(fake.sent).toHaveLength(1);
    expect(fake.sent[0]).toMatchObject({
      to: "ada@example.test",
      idempotencyKey: "skill-intake-ack:ada@example.test",
    });
  });

  it("counts each submission against the caller's IP", async () => {
    await submit(VALID);
    expect(rateLimit.calls[0]).toMatchObject({ name: "skillIntake" });
    expect(rateLimit.calls[0]!.subject).toMatch(/^ip:[0-9a-f]{64}$/);
  });

  it("answers 429 past the limit, writing and sending nothing", async () => {
    rateLimit.allowed = false;
    const res = await submit(VALID);
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("30");
    expect((await res.json()).error.code).toBe("rate_limited");
    expect(fake.rpcCalls).toEqual([]);
    expect(fake.sent).toEqual([]);
  });

  it("passes the first-touch UTM cookie through", async () => {
    const cookie = `varis_utm=${encodeURIComponent(
      JSON.stringify({ utm_source: "x", utm_campaign: "launch" }),
    )}; other=1`;
    await submit(VALID, { cookie });
    expect(fake.rpcCalls[0]!.args).toMatchObject({
      arg_utm_source: "x",
      arg_utm_medium: null,
      arg_utm_campaign: "launch",
    });
  });

  it("pretends to succeed for a filled honeypot, writing and sending nothing", async () => {
    const res = await submit({ ...VALID, website: "https://spam.test" });
    expect(res.status).toBe(200);
    expect(fake.rpcCalls).toEqual([]);
    expect(fake.sent).toEqual([]);
  });

  it("answers 400 with a detail per bad field, writing nothing", async () => {
    const res = await submit({ ...VALID, email: "nope", github_url: "https://gitlab.com/a/b" });
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error.code).toBe("invalid_request");
    expect(json.error.details).toEqual([
      { path: "/email", message: SKILL_INTAKE_ERRORS.email },
      { path: "/github_url", message: SKILL_INTAKE_ERRORS.githubUrl },
    ]);
    expect(fake.rpcCalls).toEqual([]);
  });

  it("answers 400 for a body that isn't JSON", async () => {
    const res = await submit("{not json");
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("invalid_request");
  });

  it("updates a repeat email quietly, sending nothing", async () => {
    fake.rpcResult = { data: "updated", error: null };
    const res = await submit(VALID);
    expect(res.status).toBe(200);
    expect(fake.sent).toEqual([]);
  });

  it("still records the intake past the hourly email cap, without sending", async () => {
    fake.refusedLimits = ["skillIntakeAcknowledgement"];
    vi.spyOn(console, "warn").mockImplementation(() => {});

    const res = await submit(VALID);
    expect(res.status).toBe(200);
    expect(rateLimit.calls.map((call) => call.name)).toEqual([
      "skillIntake",
      "skillIntakeAcknowledgement",
    ]);
    expect(fake.rpcCalls).toHaveLength(1);
    expect(fake.sent).toEqual([]);
  });

  it("still succeeds when the acknowledgement can't be sent", async () => {
    fake.sendResult = { ok: false, error: "RESEND_API_KEY is not set" };
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await submit(VALID);
    expect(res.status).toBe(200);
  });

  it("maps a field the database refused to that field", async () => {
    fake.rpcResult = { data: null, error: { code: "22023", message: "github_url" } };
    const res = await submit(VALID);
    expect(res.status).toBe(400);
    expect((await res.json()).error.details).toEqual([
      { path: "/github_url", message: SKILL_INTAKE_ERRORS.githubUrl },
    ]);
  });

  it("answers 500 without detail when the database fails", async () => {
    fake.rpcResult = { data: null, error: { code: "08006", message: "connection lost" } };
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await submit(VALID);
    expect(res.status).toBe(500);
    const json = await res.json();
    expect(json.error.code).toBe("internal_error");
    expect(JSON.stringify(json)).not.toContain("connection lost");
    expect(fake.sent).toEqual([]);
  });
});
