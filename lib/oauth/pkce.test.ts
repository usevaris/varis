import { describe, expect, it } from "vitest";
import { isCodeVerifier, isS256Challenge, s256 } from "./pkce";

// RFC 7636 appendix B.
const VERIFIER = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
const CHALLENGE = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";

describe("PKCE", () => {
  it("matches the RFC 7636 vector", () => {
    expect(s256(VERIFIER)).toBe(CHALLENGE);
  });

  it("accepts the vector's verifier and challenge", () => {
    expect(isCodeVerifier(VERIFIER)).toBe(true);
    expect(isS256Challenge(CHALLENGE)).toBe(true);
  });

  it.each([
    ["too short", "a".repeat(42)],
    ["too long", "a".repeat(129)],
    ["a reserved character", "a".repeat(42) + "+"],
  ])("rejects a verifier that is %s", (_label, verifier) => {
    expect(isCodeVerifier(verifier)).toBe(false);
  });

  it.each(["", "plain-text-challenge", CHALLENGE + "=", CHALLENGE.slice(1)])(
    "rejects the challenge %j",
    (challenge) => {
      expect(isS256Challenge(challenge)).toBe(false);
    },
  );
});
