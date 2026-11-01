import { afterEach, describe, expect, it } from "vitest";
import { deriveInvocationKey } from "./invocation-keys";

const SECRET = Buffer.alloc(32, 7).toString("base64");

afterEach(() => {
  delete process.env.INVOCATION_DATA_KEY;
});

describe("deriveInvocationKey", () => {
  it("derives a different 32-byte key for each purpose", () => {
    process.env.INVOCATION_DATA_KEY = SECRET;

    const inputKey = deriveInvocationKey("input-hash");
    const outputKey = deriveInvocationKey("output-encryption");

    expect(inputKey).toHaveLength(32);
    expect(outputKey).toHaveLength(32);
    expect(inputKey.equals(outputKey)).toBe(false);
    expect(inputKey.equals(Buffer.from(SECRET, "base64"))).toBe(false);
  });

  it("is stable for the same secret and purpose", () => {
    process.env.INVOCATION_DATA_KEY = SECRET;
    expect(deriveInvocationKey("input-hash"))
      .toEqual(deriveInvocationKey("input-hash"));
  });

  it("refuses a missing or short secret", () => {
    expect(() => deriveInvocationKey("input-hash")).toThrow(/not set/);
    process.env.INVOCATION_DATA_KEY = Buffer.alloc(16).toString("base64");
    expect(() => deriveInvocationKey("input-hash")).toThrow(/at least 32 bytes/);
  });
});
