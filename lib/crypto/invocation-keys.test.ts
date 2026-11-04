import { afterEach, describe, expect, it } from "vitest";
import {
  currentInvocationKeyVersion,
  deriveInvocationKey,
  invocationKeyVersions,
} from "./invocation-keys";

const SECRET_1 = Buffer.alloc(32, 7).toString("base64");
const SECRET_2 = Buffer.alloc(32, 8).toString("base64");

afterEach(() => {
  delete process.env.INVOCATION_DATA_KEY_V1;
  delete process.env.INVOCATION_DATA_KEY_V2;
  delete process.env.INVOCATION_DATA_KEY_V10;
});

describe("invocation key versions", () => {
  it("lists every configured version, newest first, by number not text", () => {
    process.env.INVOCATION_DATA_KEY_V1 = SECRET_1;
    process.env.INVOCATION_DATA_KEY_V2 = SECRET_2;
    process.env.INVOCATION_DATA_KEY_V10 = SECRET_2;

    expect(invocationKeyVersions()).toEqual([10, 2, 1]);
    expect(currentInvocationKeyVersion()).toBe(10);
  });

  it("throws when no version is set", () => {
    expect(() => invocationKeyVersions()).toThrow(/No INVOCATION_DATA_KEY_V<n>/);
  });
});

describe("deriveInvocationKey", () => {
  it("derives a different 32-byte key for each purpose", () => {
    process.env.INVOCATION_DATA_KEY_V1 = SECRET_1;

    const inputKey = deriveInvocationKey("input-hash");
    const outputKey = deriveInvocationKey("output-encryption");

    expect(inputKey).toHaveLength(32);
    expect(outputKey).toHaveLength(32);
    expect(inputKey.equals(outputKey)).toBe(false);
    expect(inputKey.equals(Buffer.from(SECRET_1, "base64"))).toBe(false);
  });

  it("uses the newest version by default, and any version on request", () => {
    process.env.INVOCATION_DATA_KEY_V1 = SECRET_1;
    process.env.INVOCATION_DATA_KEY_V2 = SECRET_2;

    expect(deriveInvocationKey("input-hash"))
      .toEqual(deriveInvocationKey("input-hash", 2));
    expect(deriveInvocationKey("input-hash", 1))
      .not.toEqual(deriveInvocationKey("input-hash", 2));
  });

  it("refuses a missing or short secret", () => {
    process.env.INVOCATION_DATA_KEY_V1 = SECRET_1;
    expect(() => deriveInvocationKey("input-hash", 3)).toThrow(/V3 is not set/);

    process.env.INVOCATION_DATA_KEY_V1 = Buffer.alloc(16).toString("base64");
    expect(() => deriveInvocationKey("input-hash")).toThrow(/at least 32 bytes/);
  });
});
