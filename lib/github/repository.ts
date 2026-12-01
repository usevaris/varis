import "server-only";
import { githubRequest, repositoryPath } from "./api";

// What the publishing app does in a creator's repository: read a commit's
// files, and report on the commit with a check run. Never a write to the
// repository itself; the app has read-only access to contents.
//
// https://docs.github.com/en/rest/git/trees
// https://docs.github.com/en/rest/checks/runs

/** The check run's name, as the commit's checks list shows it. */
export const CHECK_RUN_NAME = "Varis";

/** GitHub's limit on a check run's summary. */
const SUMMARY_LIMIT = 65_535;

/** One entry of a commit's tree, as GitHub lists it. */
export type TreeEntry = {
  path: string;
  mode: string;
  type: "blob" | "tree" | "commit";
  /** The Git object SHA: the blob SHA for a file, the tree SHA for a folder. */
  sha: string;
  /** Bytes. Files only. */
  size?: number;
};

export type CommitTree = {
  entries: TreeEntry[];
  /**
   * GitHub cut the list short: past 100,000 entries or 7 MB. Varis can't tell
   * what's missing, so a truncated tree publishes nothing.
   */
  truncated: boolean;
};

/** Every file and folder in a commit, recursively, in one call. */
export async function readCommitTree(
  token: string,
  repositoryFullName: string,
  commitSha: string,
): Promise<CommitTree> {
  const tree = await githubRequest<{ tree: TreeEntry[]; truncated: boolean }>(
    `/repos/${repositoryPath(repositoryFullName)}/git/trees/${commitSha}?recursive=1`,
    { token },
  );
  return { entries: tree.tree, truncated: tree.truncated };
}

/** Starts a check run on a commit, shown as in progress. Returns its ID. */
export async function startCheckRun(
  token: string,
  repositoryFullName: string,
  headSha: string,
): Promise<number> {
  const run = await githubRequest<{ id: number }>(
    `/repos/${repositoryPath(repositoryFullName)}/check-runs`,
    {
      token,
      method: "POST",
      body: { name: CHECK_RUN_NAME, head_sha: headSha, status: "in_progress" },
    },
  );
  return run.id;
}

export type CheckRunResult = {
  /** success: published. failure: nothing published, the creator must act. neutral: nothing to publish. */
  conclusion: "success" | "failure" | "neutral";
  /** One line, shown beside the check's name. */
  title: string;
  /** Markdown, shown on the check's page. */
  summary: string;
};

/** Completes a check run with its result. */
export async function completeCheckRun(
  token: string,
  repositoryFullName: string,
  checkRunId: number,
  result: CheckRunResult,
): Promise<void> {
  await githubRequest(
    `/repos/${repositoryPath(repositoryFullName)}/check-runs/${checkRunId}`,
    {
      token,
      method: "PATCH",
      body: {
        status: "completed",
        conclusion: result.conclusion,
        output: {
          title: result.title,
          summary: result.summary.slice(0, SUMMARY_LIMIT),
        },
      },
    },
  );
}
