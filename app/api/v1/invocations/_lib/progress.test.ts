import { describe, expect, it } from "vitest";
import type { InvocationRow } from "./errors";
import { describeTimeLeft, progressOf } from "./progress";

const NOW = new Date("2026-11-01T12:00:00Z");

function running(overrides: Partial<InvocationRow> = {}): InvocationRow {
  return {
    id: "var_invk_00000000000001",
    request_id: "var_req_test",
    service_id: "var_serv_00000000000001",
    input_hash: null,
    status: "processing",
    failure_reason: null,
    completed_at: null,
    output_stored: false,
    provider_accepted_at: null,
    progress_percent: null,
    estimated_completion_at: null,
    provider_message: null,
    ...overrides,
  };
}

const secondsFromNow = (seconds: number) =>
  new Date(NOW.getTime() + seconds * 1000).toISOString();

describe("progressOf", () => {
  it("asks again in 30 seconds when there's no ETA", () => {
    expect(progressOf(running(), NOW)).toEqual({
      accepted: false,
      progressPercent: null,
      estimatedCompletionAt: null,
      etaIn: null,
      providerMessage: null,
      retryAfterSeconds: 30,
    });
  });

  it("carries what the provider reported on an accepted call", () => {
    const progress = progressOf(
      running({
        provider_accepted_at: NOW.toISOString(),
        progress_percent: 40,
        estimated_completion_at: secondsFromNow(720),
        provider_message: "Rendering frame 400 of 1000",
      }),
      NOW,
    );

    expect(progress).toMatchObject({
      accepted: true,
      progressPercent: 40,
      etaIn: "about 12 minutes",
      providerMessage: "Rendering frame 400 of 1000",
    });
  });

  it.each([
    [12, 12],
    [2, 5],
    [-60, 5],
    [600, 30],
  ])("clamps Retry-After for an ETA %i seconds away to %i", (seconds, expected) => {
    const row = running({ estimated_completion_at: secondsFromNow(seconds) });
    expect(progressOf(row, NOW).retryAfterSeconds).toBe(expected);
  });
});

describe("describeTimeLeft", () => {
  it.each([
    [-5, "past the provider's estimate"],
    [0, "past the provider's estimate"],
    [45, "less than a minute"],
    [60, "less than a minute"],
    [90, "about 2 minutes"],
    [61, "about 1 minute"],
    [720, "about 12 minutes"],
    [3600, "about 1 hour"],
    [3 * 3600 + 600, "about 3 hours"],
  ])("describes %i seconds as %s", (seconds, words) => {
    expect(describeTimeLeft(seconds)).toBe(words);
  });
});
