import "server-only";
import { type CheckRunResult, readCommitTree } from "./repository";

// Where an accepted push meets the skill pipeline: the publisher is a
// member, and this turns the commit's files into skill versions.
//
// Phase 5 stops at reading the commit's tree, which proves the installation
// token and the Trees API work against a real repository. Phase 6 replaces
// the body with discovery, validation, and versioning, and returns the check
// run's real result.

export type AcceptedPush = {
  token: string;
  ownerId: string;
  publisherUserId: string;
  repositoryFullName: string;
  headSha: string;
};

/** Publishes the skills in a pushed commit. Returns the check run's result. */
export async function publishPush(push: AcceptedPush): Promise<CheckRunResult> {
  const tree = await readCommitTree(push.token, push.repositoryFullName, push.headSha);

  if (tree.truncated) {
    return {
      conclusion: "failure",
      title: "Not published: the repository is too large to read",
      summary:
        "GitHub listed only part of this commit's files, so Varis can't tell which skills changed. Nothing was published.",
    };
  }

  const files = tree.entries.filter((e) => e.type === "blob").length;
  return {
    conclusion: "neutral",
    title: "Received",
    summary:
      `Varis read ${files} files from this commit. Publishing skills from GitHub isn't switched on yet, so nothing was published.`,
  };
}
