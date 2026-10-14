import { describe, expect, it } from "vitest";
import { formatFullName } from "@/lib/format";

describe("formatFullName", () => {
  it("joins first and last names", () => {
    expect(formatFullName("Ada", "Lovelace")).toBe("Ada Lovelace");
  });

  it("shows only the first name when there is no last name", () => {
    expect(formatFullName("Ada", null)).toBe("Ada");
    expect(formatFullName("Ada", undefined)).toBe("Ada");
    expect(formatFullName("Ada", "  ")).toBe("Ada");
  });

  it("shows only the last name when there is no first name", () => {
    expect(formatFullName(null, "Lovelace")).toBe("Lovelace");
  });

  it("is empty when there is no name at all", () => {
    expect(formatFullName(null, null)).toBe("");
    expect(formatFullName(undefined, "")).toBe("");
  });
});
