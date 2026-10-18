import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const captureException = vi.hoisted(() => vi.fn());
vi.mock("@sentry/nextjs", () => ({ captureException }));

import type { Event } from "@sentry/nextjs";
import {
  dropSensitiveBreadcrumb,
  errorReportingOptions,
  errorTags,
  redactTokens,
  reportError,
  scrubEvent,
} from "./error-reporting";

const DEVICE_TOKEN = "var_dt_" + "A1b2C3d4".repeat(8);
const AGENT_KEY = "var_ak_" + "Z9y8X7w6".repeat(8);
const OAUTH_TOKEN = "var_oat_" + "Q1w2E3r4".repeat(8);

const OWNER = "var_ownr_A7xK9mQ2pL4tRs";
const AGENT = "var_agnt_B8yL0nR3qM5uSt";
const SERVICE = "var_srvc_C9zM1oS4rN6vTu";
const INVOCATION = "var_invk_D0aN2pT5sO7wUv";
const USER = "0f8fad5b-d9cb-469f-a165-70867728950e";
const REQUEST = "var_req_7c9e6679-7425-40de-944b-e07fc1f90ae7";

describe("redactTokens", () => {
  it.each([DEVICE_TOKEN, AGENT_KEY, OAUTH_TOKEN])("redacts %s", (token) => {
    const prefix = token.slice(0, token.lastIndexOf("_") + 1);

    expect(redactTokens(`Bearer ${token} rejected`)).toBe(
      `Bearer ${prefix}[redacted] rejected`,
    );
  });

  it("redacts every token in a string, and leaves IDs alone", () => {
    expect(redactTokens(`${AGENT_KEY} and ${OAUTH_TOKEN} for ${OWNER}`)).toBe(
      `var_ak_[redacted] and var_oat_[redacted] for ${OWNER}`,
    );
  });
});

describe("scrubEvent", () => {
  function eventWithTokens(): Event {
    return {
      message: `failed for ${DEVICE_TOKEN}`,
      exception: {
        values: [{ type: "Error", value: `bad credential ${AGENT_KEY}` }],
      },
      breadcrumbs: [
        { category: "navigation", message: `token=${OAUTH_TOKEN}` },
        { category: "custom", data: { header: `Bearer ${AGENT_KEY}` } },
      ],
      extra: { nested: { deeper: [`k=${DEVICE_TOKEN}`] } },
      request: {
        url: "https://api.usevaris.com/v1/invoke",
        headers: {
          Authorization: `Bearer ${AGENT_KEY}`,
          cookie: "sb-access-token=secret",
          "X-Forwarded-For": "203.0.113.7",
          "x-vercel-ip-city": "Lagos",
          "user-agent": "varis-cli/1.0",
          "x-varis-owner-identifier": OWNER,
        },
        cookies: { "sb-access-token": "secret" },
        data: '{"input":{"city":"Lagos"}}',
      },
    };
  }

  it("keeps only allowlisted headers: no Authorization, Cookie, IP, or geo", () => {
    const event = scrubEvent(eventWithTokens());

    expect(event.request?.headers).toEqual({
      "user-agent": "varis-cli/1.0",
      "x-varis-owner-identifier": OWNER,
    });
  });

  it("removes the request body and cookies", () => {
    const event = scrubEvent(eventWithTokens());

    expect(event.request?.data).toBeUndefined();
    expect(event.request?.cookies).toBeUndefined();
  });

  it("redacts tokens in messages, exception values, breadcrumbs, and extra data", () => {
    const event = scrubEvent(eventWithTokens());

    expect(event.message).toBe("failed for var_dt_[redacted]");
    expect(event.exception?.values?.[0].value).toBe(
      "bad credential var_ak_[redacted]",
    );
    expect(event.breadcrumbs?.[0].message).toBe("token=var_oat_[redacted]");
    expect(event.breadcrumbs?.[1].data).toEqual({
      header: "Bearer var_ak_[redacted]",
    });
    expect(event.extra).toEqual({
      nested: { deeper: ["k=var_dt_[redacted]"] },
    });
    expect(JSON.stringify(event)).not.toMatch(/var_(dt|ak|oat)_[A-Za-z0-9]/);
  });

  it("survives a cycle", () => {
    const extra: Record<string, unknown> = { token: AGENT_KEY };
    extra.self = extra;

    const event = scrubEvent({ extra });

    expect(event.extra?.token).toBe("var_ak_[redacted]");
  });
});

describe("dropSensitiveBreadcrumb", () => {
  it.each(["console", "fetch", "xhr", "http"])("drops %s breadcrumbs", (category) => {
    expect(dropSensitiveBreadcrumb({ category, message: "x" })).toBeNull();
  });

  it("keeps navigation breadcrumbs", () => {
    const crumb = { category: "navigation", data: { to: "/dashboard" } };

    expect(dropSensitiveBreadcrumb(crumb)).toBe(crumb);
  });
});

describe("errorTags", () => {
  it("tags every ID by its snake_case name", () => {
    expect(
      errorTags({
        where: "ledger.settle_invocation",
        ownerId: OWNER,
        agentId: AGENT,
        serviceId: SERVICE,
        invocationId: INVOCATION,
        userId: USER,
        requestId: REQUEST,
      }),
    ).toEqual({
      where: "ledger.settle_invocation",
      owner_id: OWNER,
      agent_id: AGENT,
      service_id: SERVICE,
      invocation_id: INVOCATION,
      user_id: USER,
      request_id: REQUEST,
    });
  });

  it("drops anything that isn't an ID", () => {
    const context = {
      where: "Free text with spaces",
      ownerId: "someone@example.com",
      agentId: AGENT_KEY,
      serviceId: OWNER,
      invocationId: '{"temp_c":31}',
      userId: "Ada Lovelace",
      requestId: null,
      email: "someone@example.com",
      body: { city: "Lagos" },
    };

    expect(errorTags(context)).toEqual({});
  });
});

describe("reportError", () => {
  beforeEach(() => {
    captureException.mockReset();
    vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", "https://key@o0.ingest.sentry.io/0");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("sends the error with its ID tags, grouped by call site", () => {
    const error = new Error("settle failed");

    reportError(error, {
      where: "ledger.settle_invocation",
      ownerId: OWNER,
      invocationId: INVOCATION,
    });

    expect(captureException).toHaveBeenCalledWith(error, {
      tags: {
        where: "ledger.settle_invocation",
        owner_id: OWNER,
        invocation_id: INVOCATION,
      },
      fingerprint: ["{{ default }}", "ledger.settle_invocation"],
    });
  });

  it("wraps a Supabase error value, keeping its message and code only", () => {
    reportError(
      { message: "connection refused", code: "08006", details: "Key (email)=(a@b.co)" },
      { where: "ledger.credit_topup" },
    );

    const [sent] = captureException.mock.calls[0];
    expect(sent).toBeInstanceOf(Error);
    expect(sent.message).toBe("connection refused");
    expect(sent.name).toBe("DatabaseError 08006");
    expect(JSON.stringify(sent)).not.toContain("a@b.co");
  });

  it("does nothing when the DSN is unset", () => {
    vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", "");

    reportError(new Error("boom"), { where: "ledger.credit_topup" });

    expect(captureException).not.toHaveBeenCalled();
  });

  it("never throws, even if Sentry does", () => {
    captureException.mockImplementation(() => {
      throw new Error("sentry down");
    });

    expect(() => reportError(new Error("boom"), { where: "x" })).not.toThrow();
  });
});

describe("errorReportingOptions", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("is disabled without a DSN", () => {
    vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", "");

    expect(errorReportingOptions().enabled).toBe(false);
  });

  it("reports errors only, from VERCEL_ENV, with nothing personal collected", () => {
    vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", "https://key@o0.ingest.sentry.io/0");
    vi.stubEnv("VERCEL_ENV", "preview");

    const options = errorReportingOptions();

    expect(options).toMatchObject({
      enabled: true,
      environment: "preview",
      tracesSampleRate: 0,
      tracePropagationTargets: [],
      dataCollection: { userInfo: false, cookies: false, httpBodies: [] },
      beforeSend: scrubEvent,
    });
    expect(options).not.toHaveProperty("integrations");
  });

  it("falls back to development", () => {
    vi.stubEnv("VERCEL_ENV", undefined);
    vi.stubEnv("NEXT_PUBLIC_VERCEL_ENV", undefined);

    expect(errorReportingOptions().environment).toBe("development");
  });
});
