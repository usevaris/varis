import { describe, expect, it } from "vitest";
import {
  isValidWebhookSignature,
  readCheckRunRerun,
  readInstallationEvent,
  readPushEvent,
} from "./webhook";

describe("isValidWebhookSignature", () => {
  // The test vector on GitHub's "Validating webhook deliveries" page.
  const secret = "It's a Secret to Everybody";
  const body = "Hello, World!";
  const signature = "sha256=757107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17";

  it("accepts GitHub's documented example", () => {
    expect(isValidWebhookSignature(body, signature, secret)).toBe(true);
  });

  it("rejects a changed body", () => {
    expect(isValidWebhookSignature(`${body} `, signature, secret)).toBe(false);
  });

  it("rejects another secret", () => {
    expect(isValidWebhookSignature(body, signature, "guess")).toBe(false);
  });

  it("rejects a missing, bare, or short header", () => {
    expect(isValidWebhookSignature(body, null, secret)).toBe(false);
    expect(isValidWebhookSignature(body, signature.slice(7), secret)).toBe(false);
    expect(isValidWebhookSignature(body, "sha256=abc", secret)).toBe(false);
  });
});

function push(overrides: Record<string, unknown> = {}) {
  return {
    ref: "refs/heads/main",
    after: "a".repeat(40),
    deleted: false,
    repository: { id: 7001, full_name: "ada/skills", default_branch: "main" },
    sender: { id: 1001, login: "ada" },
    installation: { id: 5001 },
    ...overrides,
  };
}

describe("readPushEvent", () => {
  it("reads a push to the default branch", () => {
    expect(readPushEvent(push())).toEqual({
      kind: "publish",
      push: {
        installationId: 5001,
        repositoryId: 7001,
        repositoryFullName: "ada/skills",
        headSha: "a".repeat(40),
        ref: "refs/heads/main",
        senderGithubId: 1001,
        senderLogin: "ada",
      },
    });
  });

  it("follows the repository's own default branch", () => {
    const p = push({
      ref: "refs/heads/trunk",
      repository: { id: 7001, full_name: "ada/skills", default_branch: "trunk" },
    });
    expect(readPushEvent(p).kind).toBe("publish");
  });

  it("ignores other branches and tags", () => {
    expect(readPushEvent(push({ ref: "refs/heads/feature" }))).toEqual({
      kind: "ignore",
      reason: "not_default_branch",
    });
    expect(readPushEvent(push({ ref: "refs/tags/main" }))).toEqual({
      kind: "ignore",
      reason: "not_default_branch",
    });
  });

  it("ignores a deleted branch", () => {
    expect(readPushEvent(push({ deleted: true, after: "0".repeat(40) }))).toEqual({
      kind: "ignore",
      reason: "branch_deleted",
    });
  });

  it("ignores a payload missing what Varis needs", () => {
    expect(readPushEvent(push({ installation: undefined })).kind).toBe("ignore");
    expect(readPushEvent(push({ sender: { id: "1001", login: "ada" } })).kind).toBe("ignore");
    expect(readPushEvent(null)).toEqual({ kind: "ignore", reason: "malformed" });
  });
});

describe("readInstallationEvent", () => {
  it("reads the actions Varis records", () => {
    for (const action of ["deleted", "suspend", "unsuspend"]) {
      expect(readInstallationEvent({ action, installation: { id: 5001 } })).toEqual({
        installationId: 5001,
        action,
      });
    }
  });

  it("skips created and new_permissions_accepted", () => {
    expect(readInstallationEvent({ action: "created", installation: { id: 5001 } })).toBeNull();
    expect(
      readInstallationEvent({ action: "new_permissions_accepted", installation: { id: 5001 } }),
    ).toBeNull();
  });
});

describe("readCheckRunRerun", () => {
  it("reads a re-run of a check run", () => {
    expect(
      readCheckRunRerun({
        action: "rerequested",
        check_run: { id: 8800, head_sha: "a".repeat(40) },
        installation: { id: 5001 },
        sender: { id: 10137, login: "ghost" },
      }),
    ).toEqual({ checkRunId: 8800, installationId: 5001 });
  });

  it("skips every other check_run action", () => {
    expect(
      readCheckRunRerun({ action: "created", check_run: { id: 8800 }, installation: { id: 5001 } }),
    ).toBeNull();
  });
});
