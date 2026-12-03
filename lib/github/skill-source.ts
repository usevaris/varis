import "server-only";
import type { SkillSource } from "@/lib/skills/publishing/pipeline";
import { type CommitTree, readBlob } from "./repository";

// A push's commit, described for the skill pipeline: its files with their
// blob SHAs, each folder's tree SHA for skipping unchanged skills, and a way
// to read a file. Submodules aren't files and are left out; symbolic links
// are kept, for the pipeline to leave out with a notice.

export type PushedCommit = {
  token: string;
  tree: CommitTree;
  ownerId: string;
  publisherUserId: string;
  installationId: number;
  deliveryId: string;
  repositoryId: number;
  repositoryFullName: string;
  commitSha: string;
};

/** The commit as a SkillSource. */
export function githubSkillSource(commit: PushedCommit): SkillSource {
  // GitHub's file list mixes folders ("tree") and files ("blob"). Keep each
  // folder's tree SHA by path, for the pipeline's unchanged-skill check, and
  // the repository root's under "".
  const folderTreeShas = new Map<string, string>([["", commit.tree.sha]]);
  for (const entry of commit.tree.entries) {
    if (entry.type === "tree") folderTreeShas.set(entry.path, entry.sha);
  }

  return {
    kind: "github",
    ownerId: commit.ownerId,
    publisherUserId: commit.publisherUserId,
    // A SKILL.md at the top makes the repository one skill, named after it.
    rootName: commit.repositoryFullName.split("/")[1].toLowerCase(),
    // Only files. Submodules ("commit") are other repositories, not files.
    files: commit.tree.entries
      .filter((e) => e.type === "blob")
      .map((e) => ({ path: e.path, blobSha: e.sha, size: e.size ?? 0, mode: e.mode })),
    folderTreeShas,
    // Downloads a file from GitHub only when the pipeline asks for it.
    readBlob: (sha) => readBlob(commit.token, commit.repositoryFullName, sha),
    github: {
      repositoryId: commit.repositoryId,
      repositoryFullName: commit.repositoryFullName,
      installationId: commit.installationId,
      deliveryId: commit.deliveryId,
      commitSha: commit.commitSha,
    },
  };
}
