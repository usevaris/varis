import { describe, expect, it } from "vitest";
import {
  codeDigits,
  describeCodeError,
  EMAIL_CODE_LENGTH,
  isCompleteCode,
} from "@/lib/auth/email-code";

describe("codeDigits", () => {
  it("keeps only digits, up to the code's length", () => {
    expect(codeDigits("123456")).toBe("123456");
    expect(codeDigits("123 456")).toBe("123456");
    expect(codeDigits("Your code: 654321.")).toBe("654321");
    expect(codeDigits("1234567890")).toBe("123456");
    expect(codeDigits("abc")).toBe("");
  });
});

describe("isCompleteCode", () => {
  it("is true only for exactly the right number of digits", () => {
    expect(EMAIL_CODE_LENGTH).toBe(6);
    expect(isCompleteCode("123456")).toBe(true);
    expect(isCompleteCode("12345")).toBe(false);
    expect(isCompleteCode("12345a")).toBe(false);
    expect(isCompleteCode("")).toBe(false);
  });
});

describe("describeCodeError", () => {
  it("explains a wrong or expired code, and rate limits, in plain words", () => {
    expect(describeCodeError({ code: "otp_expired", message: "Token has expired or is invalid" }))
      .toBe("That code is wrong or has expired. Check it, or send a new one.");
    expect(describeCodeError({ code: "over_email_send_rate_limit", message: "x" }))
      .toBe("Too many attempts. Wait a minute, then try again.");
  });

  it("falls back to Supabase's message for anything else", () => {
    expect(describeCodeError({ message: "Network error" })).toBe("Network error");
  });
});
