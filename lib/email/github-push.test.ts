import { describe, expect, it } from "vitest";
import { githubPushEmail, pushFailureWords, pushRejectionWords } from "./github-push";

const PUSH = {
  senderLogin: "mallory",
  repositoryFullName: "ada/skills",
  headSha: "abcdef1234567890abcdef1234567890abcdef12",
  ownerName: "Ada <Labs>",
};

describe("pushRejectionWords", () => {
  it("names the pusher, the commit, and why, for an unlinked account", () => {
    const words = pushRejectionWords({ ...PUSH, reason: "unknown_sender" });
    expect(words.paragraphs[0]).toContain("@mallory pushed commit abcdef1 to ada/skills");
    expect(words.paragraphs[0]).toContain("No Varis account has the GitHub account @mallory linked");
  });

  it("says the linked user isn't a member", () => {
    const words = pushRejectionWords({ ...PUSH, reason: "not_member" });
    expect(words.paragraphs[0]).toContain("isn't a member of Ada <Labs>");
  });
});

describe("pushFailureWords", () => {
  it("apologises, says it's on Varis, and offers a re-run when there's a check", () => {
    const words = pushFailureWords({ ...PUSH, canRerun: true });
    const text = words.paragraphs.join(" ");
    expect(text).toContain("a problem on our side");
    expect(text).toContain("Nothing in your repository caused this.");
    expect(text).toContain("re-run the Varis check, or push a new commit");
  });

  it("offers only a new push when there's no check to re-run", () => {
    const text = pushFailureWords({ ...PUSH, canRerun: false }).paragraphs.join(" ");
    expect(text).toContain("To try again, push a new commit.");
    expect(text).not.toContain("re-run");
  });
});

describe("githubPushEmail", () => {
  const email = githubPushEmail({
    words: pushRejectionWords({ ...PUSH, reason: "not_member" }),
    badge: "Push not published",
    to: "ada@example.test",
    repositoryFullName: PUSH.repositoryFullName,
    ownerName: PUSH.ownerName,
    idempotencyKey: "github-push-rejected-d-1-9100",
  });

  it("carries the caller's idempotency key and address", () => {
    expect(email.idempotencyKey).toBe("github-push-rejected-d-1-9100");
    expect(email.to).toBe("ada@example.test");
  });

  it("escapes the workspace name in HTML and keeps it plain in text", () => {
    expect(email.html).toContain("Ada &lt;Labs&gt;");
    expect(email.html).not.toContain("Ada <Labs>");
    expect(email.text).toContain("Ada <Labs>");
  });

  it("uses no em dashes", () => {
    const failure = pushFailureWords({ ...PUSH, canRerun: true });
    expect([email.text, ...failure.paragraphs].join(" ")).not.toContain("—");
  });
});
