import { describe, expect, it } from "vitest";
import { inspectFolder } from "./inspect-folder";
import type { PickedFolder } from "./pick-folder";

const skillMd = (name: string, extra = "") =>
  `---\nname: ${name}\ndescription: Does a thing.\n${extra}---\n\n# ${name}\n`;

function folder(
  name: string,
  files: Record<string, string | number>,
): PickedFolder {
  return {
    folderName: name,
    files: Object.entries(files).map(([path, content]) => ({
      path,
      file: typeof content === "number"
        ? new File([new Uint8Array(content)], path.split("/").pop()!)
        : new File([content], path.split("/").pop()!),
    })),
  };
}

describe("inspectFolder", () => {
  it("marks each skill folder, and passes a good one", async () => {
    const inspection = await inspectFolder(folder("skills", {
      "notes/SKILL.md": skillMd("notes"),
      "notes/scripts/run.sh": "#!/bin/sh\n",
      "README.md": "hi",
    }));
    expect([...inspection.skills]).toEqual([["notes", {
      name: "notes",
      problems: [],
    }]]);
    expect(inspection.publishable).toBe(1);
    expect(inspection.flags.size).toBe(0);
  });

  it("flags a skill nested inside another, as the pipeline fails both", async () => {
    const inspection = await inspectFolder(folder("skills", {
      "notes/SKILL.md": skillMd("notes"),
      "notes/inner/SKILL.md": skillMd("inner"),
    }));
    expect(inspection.flags.get("notes")?.length).toBeGreaterThan(0);
    expect(inspection.flags.get("notes/inner")?.length).toBeGreaterThan(0);
    expect(inspection.publishable).toBe(0);
  });

  it("flags a name that doesn't match its folder, and a price that isn't whole cents", async () => {
    const inspection = await inspectFolder(folder("skills", {
      "notes/SKILL.md": skillMd("other-name"),
      "drafts/SKILL.md": skillMd("drafts", 'metadata:\n  price: "1.50"\n'),
    }));
    expect(inspection.skills.get("notes")?.problems.length).toBeGreaterThan(0);
    expect(inspection.skills.get("drafts")?.problems.join(" ")).toContain(
      "cents",
    );
  });

  it("flags an oversized file and the skill holding it", async () => {
    const inspection = await inspectFolder(folder("notes", {
      "SKILL.md": skillMd("notes"),
      "big.bin": 1_048_577,
    }));
    expect(inspection.flags.get("big.bin")?.[0]).toContain("1 MB");
    expect(inspection.skills.get("")?.problems).toContain(
      "A file in it is over 1 MB.",
    );
  });

  it("builds the tree folders first, then files, by name", async () => {
    const { root } = await inspectFolder(folder("notes", {
      "SKILL.md": skillMd("notes"),
      "b.md": "b",
      "scripts/run.sh": "x",
      "assets/logo.png": "x",
    }));
    expect(root.children.map((c) => c.name)).toEqual([
      "assets",
      "scripts",
      "b.md",
      "SKILL.md",
    ]);
  });
});
