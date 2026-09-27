import { describe, expect, it } from "vitest";
import { formatUserCode, normaliseUserCode } from "@/lib/auth/user-code";

describe("normaliseUserCode", () => {
  it("ignores case, dashes, and spaces", () => {
    expect(normaliseUserCode("WDJB-MJHT")).toBe("WDJBMJHT");
    expect(normaliseUserCode("wdjb-mjht")).toBe("WDJBMJHT");
    expect(normaliseUserCode(" wdjb mjht ")).toBe("WDJBMJHT");
  });

  it("rejects anything that cannot be a code", () => {
    expect(normaliseUserCode("")).toBeNull();
    expect(normaliseUserCode("WDJB-MJH")).toBeNull();
    expect(normaliseUserCode("WDJB-MJHTX")).toBeNull();
    // Vowels and digits are outside the alphabet.
    expect(normaliseUserCode("WDJB-MJHA")).toBeNull();
    expect(normaliseUserCode("WDJB-MJH1")).toBeNull();
  });
});

describe("formatUserCode", () => {
  it("adds the reading dash", () => {
    expect(formatUserCode("WDJBMJHT")).toBe("WDJB-MJHT");
  });
});
