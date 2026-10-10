import { describe, expect, it } from "vitest";
import { checkInstructions, FieldErrors, MAX_INSTRUCTIONS } from "./fields";

function instructionErrors(value: unknown) {
  const errors = new FieldErrors();
  checkInstructions(value, errors);
  return errors.items;
}

describe("checkInstructions", () => {
  it("accepts a string, a blank string, and null", () => {
    expect(instructionErrors("Call org-search first.")).toEqual([]);
    expect(instructionErrors("   ")).toEqual([]);
    expect(instructionErrors(null)).toEqual([]);
  });

  it("rejects anything that isn't a string or null", () => {
    expect(instructionErrors(42)).toEqual([
      { path: "/instructions", message: "must be a string or null" },
    ]);
  });

  it("rejects more than 2,000 characters, not counting surrounding space", () => {
    expect(instructionErrors(` ${"x".repeat(MAX_INSTRUCTIONS)} `)).toEqual([]);
    expect(instructionErrors("x".repeat(MAX_INSTRUCTIONS + 1))).toEqual([
      { path: "/instructions", message: "must be at most 2000 characters" },
    ]);
  });
});
