import { describe, expect, it } from "vitest";
import { DEFAULT_SKILLS_FOLDER, skillsFolderFor, unpackCommand } from "./client-folders";

describe("skillsFolderFor", () => {
  it("maps each app's registered name to its skills folder, however it's written", () => {
    expect(skillsFolderFor("Claude Code")).toBe("~/.claude/skills");
    expect(skillsFolderFor("claude-code")).toBe("~/.claude/skills");
    expect(skillsFolderFor("Cursor")).toBe("~/.cursor/skills");
    expect(skillsFolderFor("Visual Studio Code")).toBe("~/.copilot/skills");
    expect(skillsFolderFor("OpenCode")).toBe("~/.config/opencode/skills");
  });

  it("falls back to the shared folder for an unknown app or none", () => {
    expect(skillsFolderFor("Some New App")).toBe(DEFAULT_SKILLS_FOLDER);
    expect(skillsFolderFor(null)).toBe(DEFAULT_SKILLS_FOLDER);
  });
});

describe("unpackCommand", () => {
  it("makes the folder, downloads, and unpacks in one line", () => {
    expect(unpackCommand("https://x.test/b", "~/.agents/skills")).toBe(
      'mkdir -p ~/.agents/skills && curl -fsSL "https://x.test/b" | tar -xz -C ~/.agents/skills',
    );
  });
});
