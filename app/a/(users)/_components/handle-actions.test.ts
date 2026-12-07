import { beforeEach, describe, expect, it, vi } from "vitest";

// The handle is saved through the user's own session, so RLS checks
// membership and owners_guard_slug refuses a reserved or locked slug. This
// proves each refusal reads as its own message.
const fake = vi.hoisted(() => ({
  updateError: null as null | { code: string; message: string },
  updates: [] as { slug: string; ownerId: string }[],
}));

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/error-reporting", () => ({ reportError: () => {} }));
vi.mock("@/lib/workspace/handle", () => ({}));
vi.mock("@/lib/supabase/actor", () => ({
  resolveActor: async () => ({
    ok: true,
    actor: { userId: "u", ownerId: "var_ownr_ada00000000001" },
  }),
}));
vi.mock("@/lib/supabase/server", () => ({
  serverClient: async () => ({
    from: () => ({
      update: ({ slug }: { slug: string }) => ({
        eq: async (_column: string, ownerId: string) => {
          fake.updates.push({ slug, ownerId });
          return { error: fake.updateError };
        },
      }),
    }),
  }),
}));

const { setOwnerSlugAction } = await import("./handle-actions");

beforeEach(() => {
  fake.updateError = null;
  fake.updates = [];
});

describe("setOwnerSlugAction", () => {
  it("saves a lowercased handle on the actor's owner", async () => {
    expect(await setOwnerSlugAction("  Ada-Skills ")).toEqual({ ok: true });
    expect(fake.updates).toEqual([{
      slug: "ada-skills",
      ownerId: "var_ownr_ada00000000001",
    }]);
  });

  it("rejects a malformed handle before writing", async () => {
    expect(await setOwnerSlugAction("-ada")).toMatchObject({ ok: false });
    expect(fake.updates).toEqual([]);
  });

  it.each([
    [{ code: "23505", message: "duplicate key" }, "ada is taken. Try another."],
    [
      { code: "23514", message: "owner_slug_reserved" },
      "ada is reserved by Varis. Try another.",
    ],
    [
      { code: "23514", message: "owner_slug_locked" },
      "Your handle can't change once you've published a skill or a service.",
    ],
  ])("explains a refusal: %o", async (error, message) => {
    fake.updateError = error;
    expect(await setOwnerSlugAction("ada")).toEqual({
      ok: false,
      error: message,
    });
  });
});
