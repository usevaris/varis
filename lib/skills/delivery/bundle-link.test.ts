import { beforeAll, describe, expect, it } from "vitest";
import { createSignedToken } from "@/lib/token-signing";
import { createBundleLink, readBundleLink } from "./bundle-link";

const VERSION = "var_skvr_00000000000001";
const FINGERPRINT = "var_fgpt_00000000000001";
const NOW = new Date("2026-12-02T10:00:00Z");

beforeAll(() => {
  process.env.LINK_SIGNING_SECRET = "test-link-secret";
});

const tokenOf = (url: string) => url.split("/skills/bundles/")[1];

describe("bundle links", () => {
  it("round-trips the version and fingerprint for 10 minutes", () => {
    const { url, expiresAt } = createBundleLink({ versionId: VERSION, fingerprint: FINGERPRINT, now: NOW });
    expect(expiresAt).toEqual(new Date(NOW.getTime() + 600_000));
    expect(readBundleLink(tokenOf(url), NOW)).toEqual({
      status: "valid",
      link: { versionId: VERSION, fingerprint: FINGERPRINT, expiresAt },
    });
    expect(readBundleLink(tokenOf(url), expiresAt)).toEqual({ status: "expired" });
  });

  it("refuses a token that was altered or signed with another secret", () => {
    const token = tokenOf(createBundleLink({ versionId: VERSION, fingerprint: FINGERPRINT, now: NOW }).url);
    // Another agent's fingerprint under the original signature.
    const signature = token.split(".")[1];
    const forged = Buffer.from(JSON.stringify({ v: 1, s: VERSION, f: "var_fgpt_99999999999999", e: 9_999_999_999 }))
      .toString("base64url");
    expect(readBundleLink(`${forged}.${signature}`, NOW)).toEqual({ status: "invalid" });
    expect(readBundleLink("not-a-token", NOW)).toEqual({ status: "invalid" });

    process.env.LINK_SIGNING_SECRET = "another-secret";
    try {
      expect(readBundleLink(token, NOW)).toEqual({ status: "invalid" });
    } finally {
      process.env.LINK_SIGNING_SECRET = "test-link-secret";
    }
  });

  it("never reads a funding link's token as a bundle link", () => {
    const funding = createSignedToken({ v: 1, o: "var_ownr_00000000000001", s: 0, e: 9_999_999_999 });
    expect(readBundleLink(funding, NOW)).toEqual({ status: "invalid" });
  });
});
