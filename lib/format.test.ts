import { describe, expect, it } from "vitest";
import {
  formatExactDateTime,
  formatFullName,
  formatRelativeTime,
} from "@/lib/format";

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

describe("formatRelativeTime", () => {
  const now = new Date(2026, 11, 3, 12, 0, 0);
  const at = (...parts: number[]) =>
    new Date(...(parts as [number, number, number, number?, number?]))
      .toISOString();
  const cases: [string, string][] = [
    [at(2026, 11, 3, 11, 59, 30), "Just now"],
    [at(2026, 11, 3, 11, 59), "1 min ago"],
    [at(2026, 11, 3, 11, 2), "58 mins ago"],
    [at(2026, 11, 3, 9, 0), "3 hrs ago"],
    [at(2026, 11, 2, 23, 0), "Yesterday"],
    [at(2026, 11, 2, 9, 0), "Yesterday"],
    [at(2026, 10, 30, 12), "3 days ago"],
    [at(2026, 10, 25, 12), "Last week"],
    [at(2026, 10, 12, 12), "3 weeks ago"],
    [at(2026, 10, 1, 12), "Last month"],
    [at(2026, 6, 3, 12), "5 mos ago"],
    [at(2025, 11, 3, 12), "Last year"],
    [at(2024, 5, 3, 12), "2 yrs ago"],
    [at(2026, 11, 3, 12, 0, 30), "In a moment"],
    [at(2026, 11, 3, 14, 0), "In 2 hrs"],
    [at(2026, 11, 4, 9, 0), "Tomorrow"],
    [at(2026, 11, 13, 12), "Next week"],
    [at(2027, 0, 2, 12), "Next month"],
  ];
  it.each(cases)("writes %s as %s", (value, expected) => {
    expect(formatRelativeTime(value, now)).toBe(expected);
  });
});

describe("formatExactDateTime", () => {
  it("writes the day, short month, year, and time to the second", () => {
    const local = new Date(2026, 11, 3, 9, 4, 7).toISOString();
    expect(formatExactDateTime(local)).toBe("3 Dec 2026 at 09:04:07");
  });
});
