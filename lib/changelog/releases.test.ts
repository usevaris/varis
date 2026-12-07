import { describe, expect, it } from "vitest";
import {
  formatReleaseDate,
  githubAvatarUrl,
  githubProfileUrl,
  releaseIndex,
  RELEASES,
  releaseNotePath,
} from "./releases";

describe("releases", () => {
  it("dates every release as a unique, real YYYY-MM-DD", () => {
    const dates = RELEASES.map((release) => release.date);
    expect(new Set(dates).size).toBe(dates.length);
    for (const date of dates) {
      expect(date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10)).toBe(date);
    }
  });

  it("lists releases newest first", () => {
    const dates = RELEASES.map((release) => release.date);
    expect([...dates].sort().reverse()).toEqual(dates);
  });

  it("gives every release a summary and at least one contributor", () => {
    for (const release of RELEASES) {
      expect(release.summary.length).toBeGreaterThan(0);
      expect(release.contributors.length).toBeGreaterThan(0);
    }
  });
});

describe("formatReleaseDate", () => {
  it("writes the date out, day first, whatever the time zone", () => {
    expect(formatReleaseDate("2026-12-07")).toBe("7 December 2026");
    expect(formatReleaseDate("2027-01-01")).toBe("1 January 2027");
  });
});

describe("GitHub links", () => {
  it("builds the profile and avatar from the login", () => {
    expect(githubProfileUrl({ github: "simin-yuan" })).toBe("https://github.com/simin-yuan");
    expect(githubAvatarUrl({ github: "simin-yuan" })).toBe(
      "https://github.com/simin-yuan.png?size=64",
    );
  });
});

describe("releaseIndex", () => {
  it("numbers newest-first releases down to 01 for the oldest", () => {
    expect([0, 1, 2].map((position) => releaseIndex(position, 3))).toEqual(["03", "02", "01"]);
    expect(releaseIndex(0, 12)).toBe("12");
  });
});

describe("releaseNotePath", () => {
  it("points at the release note in the docs", () => {
    expect(releaseNotePath({ date: "2026-12-07" })).toBe("/docs/release-notes/2026-12-07");
  });
});
