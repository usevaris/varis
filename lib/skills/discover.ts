// Finding the skills in a set of files: a push's tree or an upload's folder.
//
// The rules (spec, "Discovery rules"):
//   - A skill is the folder that directly contains a file named exactly
//     SKILL.md. Every other folder is ignored.
//   - A case variant such as skill.md is never read; it earns a warning.
//   - A skill folder with another SKILL.md anywhere beneath it fails, and so
//     does every skill nested in it. Other skills in the same push still
//     publish.
//   - A SKILL.md at the top makes the whole repository, or uploaded folder,
//     one skill, named after it.
//
// Pure: paths in, skills out.

/** One file, as a GitHub tree or an upload lists it. */
export type SourceFile = {
  /** From the repository's or upload's root, with forward slashes. */
  path: string;
  /** Git's blob SHA of the content. */
  blobSha: string;
  size: number;
  /** Git's mode: 100644 file, 100755 executable, 120000 symlink. */
  mode: string;
};

export type DiscoveredSkill = {
  /** The skill's folder from the root; '' when SKILL.md is at the top. */
  folder: string;
  /** The folder's name: what the frontmatter name must equal. */
  name: string;
  /** Every file in the folder, with paths relative to it. */
  files: SourceFile[];
};

export type FailedDiscovery = DiscoveredSkill & { problem: string };

export type Discovery = {
  skills: DiscoveredSkill[];
  /** Nested skills: each fails, and the folders holding them. */
  failed: FailedDiscovery[];
  /** Case variants of SKILL.md, which are never read. */
  warnings: string[];
};

const SKILL_FILE = "SKILL.md";

/**
 * Finds the skills among `files`. `rootName` names a skill whose SKILL.md is
 * at the top: the repository's name, or the uploaded folder's.
 */
export function discoverSkills(files: SourceFile[], rootName: string): Discovery {
  // Step 1: find every folder that directly holds a SKILL.md.
  //
  // `files` is a flat list of every file in the repository, such as
  //   skills/notes/SKILL.md
  //   skills/notes/scripts/run.sh
  //   README.md
  // For each one, look at its file name, the part after the last slash.
  // Exactly "SKILL.md" makes the folder around it a skill: "skills/notes"
  // goes into `folders`. A near miss, such as "skill.md", is never read, so
  // it earns a warning instead. Every other file is skipped here; it's
  // gathered into its skill in step 3.
  const folders = new Set<string>();
  const warnings: string[] = [];

  for (const file of files) {
    const base = basename(file.path);
    if (base === SKILL_FILE) folders.add(dirname(file.path));
    else if (base.toLowerCase() === SKILL_FILE.toLowerCase()) {
      warnings.push(
        `\`${file.path}\` isn't read: Varis only reads a file named exactly \`SKILL.md\`.`,
      );
    }
  }

  // Step 2: find skills inside other skills.
  //
  // Compare every skill folder with every other. If "a/b" is inside "a",
  // both are marked as nested: a skill can't hold another skill, because the
  // outer one's bundle would carry the inner one's files too. With the usual
  // handful of skills in a repository, comparing every pair is instant.
  const nested = new Set<string>();
  for (const outer of folders) {
    for (const inner of folders) {
      if (outer !== inner && isInside(inner, outer)) {
        nested.add(outer);
        nested.add(inner);
      }
    }
  }

  // Step 3: build each skill, in a stable order.
  //
  // For each folder: its name is the folder's own name ("skills/notes" is
  // "notes"), or the repository's name when SKILL.md is at the top. Its
  // files are everything under the folder, with the folder taken off the
  // front of each path ("skills/notes/scripts/run.sh" becomes
  // "scripts/run.sh"). A nested folder from step 2 goes to `failed` with the
  // reason; every other one goes to `skills`.
  const skills: DiscoveredSkill[] = [];
  const failed: FailedDiscovery[] = [];
  for (const folder of [...folders].sort()) {
    const skill: DiscoveredSkill = {
      folder,
      name: folder === "" ? rootName : basename(folder),
      files: filesIn(files, folder),
    };
    if (nested.has(folder)) {
      failed.push({
        ...skill,
        problem:
          "Another `SKILL.md` sits inside this skill's folder, or this folder sits inside another skill. Move each skill into a folder of its own.",
      });
    } else {
      skills.push(skill);
    }
  }

  return { skills, failed, warnings };
}

/** The files under `folder`, with paths relative to it. */
function filesIn(files: SourceFile[], folder: string): SourceFile[] {
  if (folder === "") return files.map((f) => ({ ...f }));
  const prefix = `${folder}/`;
  return files
    .filter((f) => f.path.startsWith(prefix))
    .map((f) => ({ ...f, path: f.path.slice(prefix.length) }));
}

/** True when `inner` is a folder somewhere beneath `outer`. */
function isInside(inner: string, outer: string): boolean {
  return outer === "" ? inner !== "" : inner.startsWith(`${outer}/`);
}

function basename(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

function dirname(path: string): string {
  const slash = path.lastIndexOf("/");
  return slash === -1 ? "" : path.slice(0, slash);
}
