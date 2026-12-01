import { beforeEach, describe, expect, it, vi } from "vitest";

// The database, as the RPCs lib/github/deliveries.ts calls see it.
const db = vi.hoisted(() => ({
  claim: null as Record<string, unknown> | null,
  due: [] as string[],
  linkedUserId: null as string | null,
  isMember: false,
  calls: [] as { name: string; args: Record<string, unknown> }[],
}));

// GitHub, as lib/github/api.ts and repository.ts reach it.
const gh = vi.hoisted(() => ({
  requests: [] as { path: string; method: string; body: unknown }[],
  fail: null as string | null,
}));

const mail = vi.hoisted(() => ({ sent: [] as Record<string, unknown>[] }));

// The skill pipeline, as lib/github/publish-push.ts returns it.
const publish = vi.hoisted(() => ({
  calls: [] as Record<string, unknown>[],
  fail: false,
  result: {
    check: { conclusion: "success", title: "Published 1 skill", summary: "..." },
    emailParagraphs: null as string[] | null,
  },
}));

vi.mock("./publish-push", () => ({
  publishPush: async (push: Record<string, unknown>) => {
    publish.calls.push(push);
    if (publish.fail) throw new Error("GitHub answered 502 for /repos/ada/skills/git/trees");
    return publish.result;
  },
}));
const reported = vi.hoisted(() => vi.fn());

vi.mock("@/lib/error-reporting", () => ({ reportError: reported }));
vi.mock("@/lib/email/queue", () => ({
  queueEmail: async (email: Record<string, unknown>) => {
    mail.sent.push(email);
    return { ok: true, messageId: 1 };
  },
}));

vi.mock("./api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./api")>();
  return {
    ...actual,
    installationToken: async () => "ghs_test",
    githubRequest: async (
      path: string,
      options: { method?: string; body?: unknown },
    ) => {
      const method = options.method ?? "GET";
      gh.requests.push({ path, method, body: options.body });
      if (gh.fail && path.includes(gh.fail)) throw new actual.GithubApiError(502, path);
      if (method === "POST" && path.endsWith("/check-runs")) return { id: 9100 };
      if (path.includes("/git/trees/")) {
        return {
          tree: [
            { path: "skill-a", type: "tree", mode: "040000", sha: "t1" },
            { path: "skill-a/SKILL.md", type: "blob", mode: "100644", sha: "b1", size: 10 },
          ],
          truncated: false,
        };
      }
      return null;
    },
  };
});

vi.mock("@/lib/supabase/admin", () => ({
  adminClient: () => ({
    rpc: async (name: string, args: Record<string, unknown>) => {
      db.calls.push({ name, args });
      switch (name) {
        case "claim_github_delivery":
          return { data: db.claim ? [db.claim] : [], error: null };
        case "due_github_deliveries":
          return { data: db.due, error: null };
        case "user_id_for_github_account":
          return { data: db.linkedUserId, error: null };
        case "is_member":
          return { data: db.isMember, error: null };
        case "rerun_github_delivery":
          return { data: args.arg_check_run_id === 8800 ? "d-1" : null, error: null };
        default:
          return { data: true, error: null };
      }
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: { email: "ada@example.test" }, error: null }),
        }),
      }),
    }),
  }),
}));

import {
  MAX_ATTEMPTS,
  processGithubDelivery,
  rerunGithubDelivery,
  retryGithubDeliveries,
} from "./deliveries";

function claimed(overrides: Record<string, unknown> = {}) {
  return {
    id: "d-1",
    installation_id: 5001,
    owner_id: "var_ownr_AAAAAAAAAAAAAA",
    owner_name: "Ada's workspace",
    connected_by_user_id: "u-ada",
    repository_id: 7001,
    repository_full_name: "ada/skills",
    ref: "refs/heads/main",
    head_sha: "a".repeat(40),
    sender_github_id: 1001,
    sender_login: "ada",
    check_run_id: null,
    attempts: 1,
    ...overrides,
  };
}

function rpc(name: string) {
  return db.calls.filter((c) => c.name === name).map((c) => c.args);
}

beforeEach(() => {
  db.claim = claimed();
  db.due = [];
  db.linkedUserId = "u-ada";
  db.isMember = true;
  db.calls = [];
  gh.requests = [];
  gh.fail = null;
  publish.calls = [];
  publish.fail = false;
  publish.result.emailParagraphs = null;
  mail.sent = [];
  reported.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("processGithubDelivery", () => {
  it("does nothing when another run holds the delivery", async () => {
    db.claim = null;
    expect(await processGithubDelivery("d-1")).toBe("not_claimed");
    expect(gh.requests).toEqual([]);
  });

  it("publishes a member's push and completes the check run it started", async () => {
    expect(await processGithubDelivery("d-1")).toBe("accepted");

    expect(gh.requests[0]).toMatchObject({
      path: "/repos/ada/skills/check-runs",
      method: "POST",
      body: { name: "Varis", head_sha: "a".repeat(40), status: "in_progress" },
    });
    expect(rpc("set_github_delivery_check_run")).toEqual([
      { arg_delivery_id: "d-1", arg_check_run_id: 9100 },
    ]);
    expect(rpc("user_id_for_github_account")).toEqual([{ arg_github_user_id: "1001" }]);
    expect(gh.requests.at(-1)).toMatchObject({
      path: "/repos/ada/skills/check-runs/9100",
      method: "PATCH",
      body: { status: "completed", conclusion: "success" },
    });
    expect(rpc("finish_github_delivery")).toEqual([{
      arg_delivery_id: "d-1",
      arg_status: "done",
      arg_outcome: "accepted",
      arg_publisher_user_id: "u-ada",
      arg_error: null,
    }]);
    expect(mail.sent).toEqual([]);
  });

  it("hands the pipeline everything a push publishes from", async () => {
    await processGithubDelivery("d-1");
    expect(publish.calls).toEqual([{
      token: "ghs_test",
      deliveryId: "d-1",
      installationId: 5001,
      ownerId: "var_ownr_AAAAAAAAAAAAAA",
      publisherUserId: "u-ada",
      repositoryId: 7001,
      repositoryFullName: "ada/skills",
      headSha: "a".repeat(40),
      ref: "refs/heads/main",
    }]);
  });

  it("emails the member who connected GitHub when skills need attention", async () => {
    publish.result.emailParagraphs = ["notes: Not published. `name` must match."];
    expect(await processGithubDelivery("d-1")).toBe("accepted");

    expect(mail.sent).toHaveLength(1);
    expect(mail.sent[0]).toMatchObject({
      to: "ada@example.test",
      idempotencyKey: "github-push-report-d-1-9100",
    });
    expect(mail.sent[0].text).toContain("notes: Not published.");
  });

  it("reuses the check run an earlier try started", async () => {
    db.claim = claimed({ check_run_id: 8800, attempts: 2 });
    await processGithubDelivery("d-1");

    expect(gh.requests.some((r) => r.method === "POST")).toBe(false);
    expect(gh.requests.at(-1)?.path).toBe("/repos/ada/skills/check-runs/8800");
  });

  it("rejects a sender no Varis user linked, and emails the member who connected GitHub", async () => {
    db.linkedUserId = null;
    expect(await processGithubDelivery("d-1")).toBe("unknown_sender");

    expect(gh.requests.at(-1)).toMatchObject({
      method: "PATCH",
      body: { conclusion: "failure" },
    });
    expect(rpc("is_member")).toEqual([]);
    expect(mail.sent).toHaveLength(1);
    expect(mail.sent[0]).toMatchObject({
      to: "ada@example.test",
      idempotencyKey: "github-push-rejected-d-1-9100",
    });
    expect(rpc("finish_github_delivery")[0]).toMatchObject({
      arg_status: "done",
      arg_outcome: "unknown_sender",
      arg_publisher_user_id: null,
    });
    expect(publish.calls).toEqual([]);
  });

  it("rejects a linked user who isn't a member of the owner", async () => {
    db.isMember = false;
    db.linkedUserId = "u-grace";
    expect(await processGithubDelivery("d-1")).toBe("not_member");

    expect(rpc("is_member")).toEqual([
      { arg_owner_id: "var_ownr_AAAAAAAAAAAAAA", arg_user_id: "u-grace" },
    ]);
    expect(rpc("finish_github_delivery")[0]).toMatchObject({
      arg_outcome: "not_member",
      arg_publisher_user_id: "u-grace",
    });
    expect(mail.sent).toHaveLength(1);
  });

  it("leaves a failed try pending with its error, for the retry job", async () => {
    publish.fail = true;
    expect(await processGithubDelivery("d-1")).toBe("errored");

    expect(rpc("record_github_delivery_error")).toEqual([
      { arg_delivery_id: "d-1", arg_error: expect.stringContaining("502") },
    ]);
    expect(rpc("finish_github_delivery")).toEqual([]);
    expect(reported).toHaveBeenCalled();
  });

  it("gives up after the last attempt, failing the check run", async () => {
    db.claim = claimed({ check_run_id: 8800, attempts: MAX_ATTEMPTS + 1 });
    expect(await processGithubDelivery("d-1")).toBe("gave_up");

    expect(gh.requests).toEqual([
      expect.objectContaining({
        path: "/repos/ada/skills/check-runs/8800",
        method: "PATCH",
        body: expect.objectContaining({ conclusion: "failure" }),
      }),
    ]);
    expect(rpc("finish_github_delivery")[0]).toMatchObject({
      arg_status: "failed",
      arg_outcome: null,
    });
    expect(reported).toHaveBeenCalledWith(expect.any(Error), { where: "github_delivery.gave_up" });
  });

  it("emails the member who connected GitHub when it gives up, pointing at Re-run", async () => {
    db.claim = claimed({ check_run_id: 8800, attempts: MAX_ATTEMPTS + 1 });
    await processGithubDelivery("d-1");

    expect(mail.sent).toHaveLength(1);
    expect(mail.sent[0]).toMatchObject({
      to: "ada@example.test",
      idempotencyKey: "github-push-failed-d-1-8800",
    });
    expect(mail.sent[0].text).toContain("re-run the Varis check");
  });

  it("asks for a new push when it gave up before any check run existed", async () => {
    db.claim = claimed({ check_run_id: null, attempts: MAX_ATTEMPTS + 1 });
    expect(await processGithubDelivery("d-1")).toBe("gave_up");

    expect(gh.requests).toEqual([]);
    expect(mail.sent[0]).toMatchObject({ idempotencyKey: "github-push-failed-d-1-none" });
    expect(mail.sent[0].text).toContain("To try again, push a new commit.");
    expect(mail.sent[0].text).not.toContain("re-run");
  });
});

describe("retryGithubDeliveries", () => {
  it("processes each due delivery and counts the outcomes", async () => {
    db.due = ["d-1", "d-2"];
    const report = await retryGithubDeliveries();

    expect(rpc("claim_github_delivery").map((a) => a.arg_delivery_id)).toEqual(["d-1", "d-2"]);
    expect(report.accepted).toBe(2);
  });
});

describe("rerunGithubDelivery", () => {
  it("returns the delivery a re-run check run reopened", async () => {
    expect(await rerunGithubDelivery(8800, 5001)).toBe("d-1");
    expect(rpc("rerun_github_delivery")).toEqual([
      { arg_check_run_id: 8800, arg_installation_id: 5001 },
    ]);
  });

  it("returns null when there's nothing to re-run", async () => {
    expect(await rerunGithubDelivery(1, 5001)).toBeNull();
  });
});
