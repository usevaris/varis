import { beforeAll, describe, expect, it } from "vitest";
import { createFundingLink, readFundingLink } from "./funding-link";

const OWNER = "var_ownr_00000000000001";
const NOW = new Date("2026-10-05T12:00:00Z");

beforeAll(() => {
  process.env.FUNDING_LINK_SECRET = "test-funding-secret";
});

function tokenOf(url: string): string {
  return url.split("/fund/")[1];
}

describe("funding links", () => {
  it("round-trips the owner and shortfall while fresh", () => {
    const url = createFundingLink({ ownerId: OWNER, shortfallCredits: 12_345, now: NOW });

    expect(url).toMatch(/\/fund\/[\w-]+\.[\w-]+$/);
    expect(readFundingLink(tokenOf(url), NOW)).toEqual({
      status: "valid",
      link: {
        ownerId: OWNER,
        shortfallCredits: 12_345,
        expiresAt: new Date("2026-10-05T12:30:00Z"),
      },
    });
  });

  it("reads as expired after 30 minutes, still naming the owner", () => {
    const token = tokenOf(createFundingLink({ ownerId: OWNER, shortfallCredits: 1, now: NOW }));
    const later = new Date("2026-10-05T12:30:00Z");

    expect(readFundingLink(token, later)).toMatchObject({
      status: "expired",
      link: { ownerId: OWNER },
    });
  });

  it("rejects a token whose owner was swapped", () => {
    const token = tokenOf(createFundingLink({ ownerId: OWNER, shortfallCredits: 1, now: NOW }));
    const [, signature] = token.split(".");
    const forged = Buffer.from(
      JSON.stringify({ v: 1, o: "var_ownr_00000000000002", s: 1, e: 9_999_999_999 }),
    ).toString("base64url");

    expect(readFundingLink(`${forged}.${signature}`, NOW)).toEqual({ status: "invalid" });
  });

  it("rejects a token signed with another secret", () => {
    const token = tokenOf(createFundingLink({ ownerId: OWNER, shortfallCredits: 1, now: NOW }));
    process.env.FUNDING_LINK_SECRET = "a-different-secret";
    try {
      expect(readFundingLink(token, NOW)).toEqual({ status: "invalid" });
    } finally {
      process.env.FUNDING_LINK_SECRET = "test-funding-secret";
    }
  });

  it.each(["", "abc", "a.b.c", "!!!.???", "e30.e30"])("rejects %j", (token) => {
    expect(readFundingLink(token, NOW)).toEqual({ status: "invalid" });
  });
});
