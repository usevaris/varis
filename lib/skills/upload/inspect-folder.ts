// What an upload holds, worked out in the browser before anything is sent:
// the folder as a tree, which folders are skills, and every rule a file or
// folder breaks, so the creator sees the whole picture before Publish.
//
// It runs the pipeline's own checks, not copies of them, so the page and
// the server can't disagree:
//
//   discoverSkills   which folders hold a SKILL.md, and nested skills, which
//                    fail both (publishing/discover.ts)
//   parseSkillMd     the frontmatter: a name matching the folder, a
//                    description (publishing/frontmatter.ts)
//   readListing      a price in whole cents (publishing/listing.ts)
//   the L1 limits    per file, per skill, and per upload
//
// The server checks everything again when it publishes; this is the
// preview, never the gate.

import { discoverSkills } from "../publishing/discover";
import { parseSkillMd } from "../publishing/frontmatter";
import {
  MAX_BUNDLE_BYTES,
  MAX_FILE_BYTES,
  MAX_FILES,
  readListing,
} from "../publishing/listing";
import type { PickedFolder } from "./pick-folder";
import { normaliseRootName, uploadProblems } from "./upload-files";

export type TreeNode =
  | { kind: "folder"; name: string; path: string; children: TreeNode[] }
  | { kind: "file"; name: string; path: string; size: number; file: File };

export type SkillCheck = {
  /** The skill's name, as agents will install it after the handle. */
  name: string;
  /** Empty when the skill would publish. */
  problems: string[];
};

export type Inspection = {
  /** The picked folder itself, at path ''. */
  root: TreeNode & { kind: "folder" };
  /** Each folder that holds a SKILL.md, by path; '' for the picked folder. */
  skills: Map<string, SkillCheck>;
  /** What's wrong with a file or folder, by path. */
  flags: Map<string, string[]>;
  /** About the upload as a whole: too many files, a path twice. */
  problems: string[];
  /** Things worth knowing that stop nothing, such as a skill.md never read. */
  warnings: string[];
  /** Skills that would publish. */
  publishable: number;
};

const SKILL_FILE = "SKILL.md";

export async function inspectFolder(folder: PickedFolder): Promise<Inspection> {
  const entries = folder.files.map((f) => ({
    path: f.path,
    size: f.file.size,
  }));
  const byPath = new Map(folder.files.map((f) => [f.path, f.file]));
  const flags = new Map<string, string[]>();
  const flag = (path: string, problem: string) =>
    flags.set(path, [...(flags.get(path) ?? []), problem]);

  // Files too large on their own.
  for (const f of entries) {
    if (f.size > MAX_FILE_BYTES) {
      flag(f.path, `${megabytes(f.size)}: each file must be 1 MB or smaller.`);
    }
  }

  // Which folders are skills. Discovery reads only paths; nothing it needs
  // is in the bytes, so the hash and mode are placeholders.
  const discovery = discoverSkills(
    entries.map((f) => ({
      path: f.path,
      blobSha: "",
      size: f.size,
      mode: "100644",
    })),
    normaliseRootName(folder.folderName),
  );

  const skills = new Map<string, SkillCheck>();
  for (const failed of discovery.failed) {
    skills.set(failed.folder, {
      name: failed.name,
      problems: [failed.problem],
    });
    flag(failed.folder, failed.problem);
  }
  for (const skill of discovery.skills) {
    const problems: string[] = [];

    // The frontmatter, and the price in its metadata.
    const skillMd = byPath.get(
      skill.folder ? `${skill.folder}/${SKILL_FILE}` : SKILL_FILE,
    );
    const parsed = parseSkillMd(
      skillMd ? await skillMd.text() : "",
      skill.name,
    );
    if (!parsed.ok) problems.push(...parsed.problems);
    else {
      const listing = readListing(
        parsed.frontmatter.fields.metadata,
        new Set(),
      );
      if (!listing.ok) problems.push(...listing.problems);
    }

    // The skill's limits, counting what an agent gets: a creator's own
    // VARIS.md at the top is replaced by Varis's.
    const bundled = skill.files.filter((f) => f.path !== "VARIS.md");
    const bytes = bundled.reduce((sum, f) => sum + f.size, 0);
    if (bundled.length > MAX_FILES) {
      problems.push(
        `It has ${bundled.length} files. A skill holds up to ${MAX_FILES}.`,
      );
    }
    if (bytes > MAX_BUNDLE_BYTES) {
      problems.push(`It holds ${megabytes(bytes)}. A skill holds up to 5 MB.`);
    }
    if (bundled.some((f) => f.size > MAX_FILE_BYTES)) {
      problems.push("A file in it is over 1 MB.");
    }

    skills.set(skill.folder, { name: skill.name, problems });
    for (const problem of problems) flag(skill.folder, problem);
  }

  return {
    root: buildTree(folder),
    skills,
    flags,
    problems: uploadProblems(entries).filter((p) =>
      !p.includes("Each file must be")
    ),
    warnings: discovery.warnings,
    publishable:
      [...skills.values()].filter((s) => s.problems.length === 0).length,
  };
}

/** The folder as a tree: folders first, then files, each sorted by name. */
function buildTree(folder: PickedFolder): TreeNode & { kind: "folder" } {
  const root: TreeNode & { kind: "folder" } = {
    kind: "folder",
    name: folder.folderName,
    path: "",
    children: [],
  };
  const folders = new Map<string, TreeNode & { kind: "folder" }>([["", root]]);

  const folderAt = (path: string): TreeNode & { kind: "folder" } => {
    const existing = folders.get(path);
    if (existing) return existing;
    const slash = path.lastIndexOf("/");
    const parent = folderAt(slash < 0 ? "" : path.slice(0, slash));
    const node: TreeNode & { kind: "folder" } = {
      kind: "folder",
      name: path.slice(slash + 1),
      path,
      children: [],
    };
    parent.children.push(node);
    folders.set(path, node);
    return node;
  };

  for (const { path, file } of folder.files) {
    const slash = path.lastIndexOf("/");
    folderAt(slash < 0 ? "" : path.slice(0, slash)).children.push({
      kind: "file",
      name: path.slice(slash + 1),
      path,
      size: file.size,
      file,
    });
  }

  const sort = (node: TreeNode & { kind: "folder" }) => {
    node.children.sort((a, b) =>
      a.kind === b.kind
        ? a.name.localeCompare(b.name)
        : a.kind === "folder"
        ? -1
        : 1
    );
    for (const child of node.children) if (child.kind === "folder") sort(child);
  };
  sort(root);
  return root;
}

function megabytes(bytes: number): string {
  return `${(bytes / 1_048_576).toFixed(1)} MB`;
}
