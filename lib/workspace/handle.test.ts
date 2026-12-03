import { beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({
  slug: null as string | null,
  identities: [] as { provider: string; identity_data?: Record<string, unknown> }[],
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({
  adminClient: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({ single: () => ({ overrideTypes: async () => ({ data: { slug: fake.slug }, error: null }) }) }),
      }),
    }),
    rpc: async () => ({ data: "ada-lovelace", error: null }),
    auth: { admin: { getUserById: async () => ({ data: { user: { identities: fake.identities } }, error: null }) } },
  }),
}));

const { handleState } = await import("./handle");
const ACTOR = { userId: "u", ownerId: "var_ownr_ada00000000001" };

beforeEach(() => {
  fake.slug = null;
  fake.identities = [{ provider: "email" }];
});

describe("handleState", () => {
  it("suggests a handle when there's none, with no GitHub username before linking", async () => {
    expect(await handleState(ACTOR)).toEqual({ slug: null, suggestedSlug: "ada-lovelace", githubUsername: null });
  });

  it("reads the GitHub username from the linked identity, lowercased for a handle", async () => {
    fake.identities.push({ provider: "github", identity_data: { user_name: "AdaL" } });
    expect((await handleState(ACTOR)).githubUsername).toBe("adal");
  });

  it("suggests nothing once the workspace has a handle", async () => {
    fake.slug = "ada";
    expect(await handleState(ACTOR)).toMatchObject({ slug: "ada", suggestedSlug: null });
  });
});
