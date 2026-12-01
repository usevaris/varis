import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  result: { data: null as unknown, error: null as { code: string; message: string } | null },
  calls: [] as { name: string; args: Record<string, unknown> }[],
}));
const processed = vi.hoisted(() => [] as string[]);

vi.mock("@/lib/supabase/admin", () => ({
  adminClient: () => ({
    rpc: async (name: string, args: Record<string, unknown>) => {
      db.calls.push({ name, args });
      return db.result;
    },
  }),
}));
vi.mock("@/lib/github/deliveries", () => ({
  processGithubDelivery: async (id: string) => {
    processed.push(id);
    return "accepted";
  },
}));

import { approveSkillLink, declineSkillLink, disconnectSkillRepository } from "./source-links";

const ACTOR = { userId: "u-ada" };

beforeEach(() => {
  db.result = { data: null, error: null };
  db.calls = [];
  processed.length = 0;
});

describe("approveSkillLink", () => {
  it("links the skill and publishes the repository's latest push now", async () => {
    db.result = { data: "d-7", error: null };
    expect(await approveSkillLink(ACTOR, 12)).toEqual({ ok: true });
    expect(db.calls).toEqual([{ name: "approve_skill_link", args: { arg_request_id: 12, arg_user_id: "u-ada" } }]);
    expect(processed).toEqual(["d-7"]);
  });

  it("refuses someone outside the workspace, and an answered request", async () => {
    db.result = { data: null, error: { code: "42501", message: "not_a_member" } };
    expect(await approveSkillLink(ACTOR, 12)).toEqual({ ok: false, reason: "forbidden" });
    db.result = { data: null, error: { code: "P0002", message: "link_request_not_found" } };
    expect(await approveSkillLink(ACTOR, 12)).toEqual({ ok: false, reason: "not_found" });
    expect(processed).toEqual([]);
  });

  it("refuses a skill another repository linked meanwhile", async () => {
    db.result = { data: null, error: { code: "P0001", message: "skill_already_linked" } };
    expect(await approveSkillLink(ACTOR, 12)).toEqual({ ok: false, reason: "already_linked" });
  });
});

describe("declineSkillLink and disconnectSkillRepository", () => {
  it("report a request or skill that isn't there", async () => {
    db.result = { data: false, error: null };
    expect(await declineSkillLink(ACTOR, 12)).toEqual({ ok: false, reason: "not_found" });
    expect(await disconnectSkillRepository(ACTOR, "var_skll_x")).toEqual({ ok: false, reason: "not_found" });
  });

  it("succeed for a member", async () => {
    db.result = { data: true, error: null };
    expect(await declineSkillLink(ACTOR, 12)).toEqual({ ok: true });
    expect(await disconnectSkillRepository(ACTOR, "var_skll_x")).toEqual({ ok: true });
  });
});
