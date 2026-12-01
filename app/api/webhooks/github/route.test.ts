import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.GITHUB_APP_WEBHOOK_SECRET = "whsec_github_test";
});

const deferred = vi.hoisted(() => [] as (() => Promise<void>)[]);
const processed = vi.hoisted(() => [] as string[]);
const db = vi.hoisted(() => ({
  record: "recorded" as string,
  error: null as { code: string } | null,
  calls: [] as { name: string; args: Record<string, unknown> }[],
}));

vi.mock("next/server", () => ({ after: (callback: () => Promise<void>) => deferred.push(callback) }));
vi.mock("@/lib/error-reporting", () => ({ reportError: vi.fn() }));
vi.mock("@/lib/github/deliveries", () => ({
  processGithubDelivery: async (id: string) => {
    processed.push(id);
    return "accepted";
  },
  rerunGithubDelivery: async (checkRunId: number) => (checkRunId === 8800 ? "d-1" : null),
}));
vi.mock("@/lib/supabase/admin", () => ({
  adminClient: () => ({
    rpc: async (name: string, args: Record<string, unknown>) => {
      db.calls.push({ name, args });
      if (db.error) return { data: null, error: db.error };
      return { data: name === "record_github_delivery" ? db.record : true, error: null };
    },
  }),
}));

import { POST } from "./route";

const PUSH = {
  ref: "refs/heads/main",
  after: "a".repeat(40),
  deleted: false,
  repository: { id: 7001, full_name: "ada/skills", default_branch: "main" },
  sender: { id: 1001, login: "ada" },
  installation: { id: 5001 },
};

function delivery(event: string, payload: unknown, secret = "whsec_github_test") {
  const body = JSON.stringify(payload);
  const signature = `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
  return new Request("https://api.usevaris.com/webhooks/github", {
    method: "POST",
    headers: {
      "x-github-event": event,
      "x-github-delivery": "d-1",
      "x-hub-signature-256": signature,
    },
    body,
  });
}

beforeEach(() => {
  deferred.length = 0;
  processed.length = 0;
  db.record = "recorded";
  db.error = null;
  db.calls = [];
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
});

describe("POST /webhooks/github", () => {
  it("rejects a delivery signed with another secret, changing nothing", async () => {
    const response = await POST(delivery("push", PUSH, "wrong"));
    expect(response.status).toBe(401);
    expect(db.calls).toEqual([]);
  });

  it("records a push, answers 202, and processes it after the response", async () => {
    const response = await POST(delivery("push", PUSH));

    expect(response.status).toBe(202);
    expect(db.calls).toEqual([{
      name: "record_github_delivery",
      args: {
        arg_delivery_id: "d-1",
        arg_installation_id: 5001,
        arg_repository_id: 7001,
        arg_repository_full_name: "ada/skills",
        arg_head_sha: "a".repeat(40),
        arg_ref: "refs/heads/main",
        arg_sender_github_id: 1001,
        arg_sender_login: "ada",
      },
    }]);
    expect(processed).toEqual([]);
    await deferred[0]();
    expect(processed).toEqual(["d-1"]);
  });

  it("does not process a redelivered push again", async () => {
    db.record = "duplicate";
    const response = await POST(delivery("push", PUSH));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ outcome: "duplicate" });
    expect(deferred).toEqual([]);
  });

  it("ignores a push to another branch without touching the database", async () => {
    const response = await POST(delivery("push", { ...PUSH, ref: "refs/heads/feature" }));
    expect(await response.json()).toMatchObject({ outcome: "not_default_branch" });
    expect(db.calls).toEqual([]);
  });

  it("answers 500 when the push can't be recorded", async () => {
    db.error = { code: "08006" };
    const response = await POST(delivery("push", PUSH));
    expect(response.status).toBe(500);
    expect(deferred).toEqual([]);
  });

  it("records an uninstall", async () => {
    const response = await POST(
      delivery("installation", { action: "deleted", installation: { id: 5001 } }),
    );
    expect(response.status).toBe(200);
    expect(db.calls).toEqual([{
      name: "record_github_installation_event",
      args: { arg_installation_id: 5001, arg_action: "deleted" },
    }]);
  });

  it("processes the push behind a re-run check again", async () => {
    const response = await POST(
      delivery("check_run", {
        action: "rerequested",
        check_run: { id: 8800 },
        installation: { id: 5001 },
      }),
    );
    expect(response.status).toBe(202);
    await deferred[0]();
    expect(processed).toEqual(["d-1"]);
  });

  it("does nothing for a re-run with nothing behind it", async () => {
    const response = await POST(
      delivery("check_run", { action: "rerequested", check_run: { id: 1 }, installation: { id: 5001 } }),
    );
    expect(await response.json()).toMatchObject({ outcome: "nothing_to_rerun" });
    expect(deferred).toEqual([]);
  });

  it("acknowledges a ping and anything else without acting", async () => {
    const response = await POST(delivery("ping", { zen: "Keep it logically awesome." }));
    expect(response.status).toBe(200);
    expect(db.calls).toEqual([]);
  });
});
