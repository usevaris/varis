import type { User } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Proves only a new sign-up reaches Resend, with the names public.users holds.
const fake = vi.hoisted(() => ({
  contacts: [] as Record<string, unknown>[],
  names: { data: null as unknown },
}));

vi.mock("@/lib/email/resend", () => ({
  addSignupContact: async (contact: Record<string, unknown>) => {
    fake.contacts.push(contact);
  },
}));

vi.mock("@/lib/supabase/admin", () => ({
  adminClient: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: async () => fake.names }),
      }),
    }),
  }),
}));

import { addNewSignupToResend, isNewSignup } from "./new-signup";

const NOW = Date.parse("2026-11-03T12:00:00Z");
const minutesAgo = (minutes: number) =>
  new Date(NOW - minutes * 60_000).toISOString();

function user(fields: Partial<User>): User {
  return {
    id: "3f2b6c1e-8a4d-4f7e-9b0a-1c2d3e4f5a6b",
    email: "ada@example.test",
    created_at: minutesAgo(1),
    email_confirmed_at: minutesAgo(1),
    ...fields,
  } as User;
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  fake.contacts = [];
  fake.names = { data: { first_name: "Ada", last_name: null } };
});

describe("isNewSignup", () => {
  it("is true for an account created in the last ten minutes", () => {
    expect(isNewSignup(user({ email_confirmed_at: undefined }), NOW)).toBe(true);
  });

  it("is true for an older account that just confirmed its email", () => {
    expect(
      isNewSignup(user({ created_at: minutesAgo(60 * 24), email_confirmed_at: minutesAgo(1) }), NOW),
    ).toBe(true);
  });

  it("is false for a returning user", () => {
    expect(
      isNewSignup(user({ created_at: minutesAgo(60), email_confirmed_at: minutesAgo(60) }), NOW),
    ).toBe(false);
  });
});

describe("addNewSignupToResend", () => {
  it("adds a new user with the names public.users holds", async () => {
    await addNewSignupToResend(user({}));
    expect(fake.contacts).toEqual([
      {
        userId: "3f2b6c1e-8a4d-4f7e-9b0a-1c2d3e4f5a6b",
        email: "ada@example.test",
        firstName: "Ada",
        lastName: null,
      },
    ]);
  });

  it("still adds the contact when the names can't be read", async () => {
    fake.names = { data: null };
    await addNewSignupToResend(user({}));
    expect(fake.contacts[0]).toMatchObject({ firstName: undefined, lastName: undefined });
  });

  it("skips a returning user", async () => {
    await addNewSignupToResend(
      user({ created_at: minutesAgo(60), email_confirmed_at: minutesAgo(60) }),
    );
    expect(fake.contacts).toEqual([]);
  });
});
