import { notifyPriceChanges } from "@/lib/skills/publishing/price-notices";
import "server-only";
import { publishSkills, type SkillStore } from "@/lib/skills/publishing/pipeline";
import { reportEmailParagraphs, summariseReport } from "@/lib/skills/publishing/report";
import { supabaseSkillStore } from "@/lib/skills/publishing/store";
import { branchHead, type CheckRunResult, readCommitTree } from "./repository";
import { githubSkillSource } from "./skill-source";

// Where an accepted push meets the skill pipeline: the publisher is a member
// of the owner, so the commit's skills publish (lib/skills/publishing/pipeline.ts).
//
// Only the branch's newest commit publishes. A delivery processed after a
// later push, by a slow run, a retry, or a re-run of an old check, would
// otherwise roll skills back to older content. So the push is checked
// against the branch's head first, and an older commit reports itself
// superseded and publishes nothing.

export type AcceptedPush = {
  token: string;
  deliveryId: string;
  installationId: number;
  ownerId: string;
  publisherUserId: string;
  repositoryId: number;
  repositoryFullName: string;
  headSha: string;
  /** The pushed branch, such as refs/heads/main. */
  ref: string;
};

export type PushResult = {
  check: CheckRunResult;
  /** For the member who connected GitHub, or null when nothing needs them. */
  emailParagraphs: string[] | null;
};

/** Publishes the skills in a pushed commit. */
export async function publishPush(
  push: AcceptedPush,
  store: SkillStore = supabaseSkillStore,
  notify: typeof notifyPriceChanges = notifyPriceChanges,
): Promise<PushResult> {
  // Is this commit still the branch's newest? If someone has pushed since,
  // publish nothing: that later push publishes the newer content.
  const head = await branchHead(push.token, push.repositoryFullName, push.ref);
  if (head !== push.headSha) {
    return {
      check: {
        conclusion: "neutral",
        title: "Superseded by a newer commit",
        summary:
          "A newer commit is on this branch, so Varis publishes that one instead. Nothing was published from this commit.",
      },
      emailParagraphs: null,
    };
  }

  // Every file in the commit, in one call. GitHub cuts the list short for
  // very large repositories; a partial list can't say which skills exist,
  // so nothing publishes.
  const tree = await readCommitTree(push.token, push.repositoryFullName, push.headSha);
  if (tree.truncated) {
    return {
      check: {
        conclusion: "failure",
        title: "Not published: the repository is too large to read",
        summary:
          "GitHub listed only part of this commit's files, so Varis can't tell which skills changed. Nothing was published.",
      },
      emailParagraphs: [
        "The repository is so large that GitHub listed only part of the commit's files, so Varis couldn't tell which skills changed and published nothing. Varis can't read repositories this large yet.",
      ],
    };
  }

  // Publish every skill in it, then turn the result into the check run's
  // words and, when something needs the creator, the email's.
  const report = await publishSkills(
    githubSkillSource({
      token: push.token,
      tree,
      ownerId: push.ownerId,
      publisherUserId: push.publisherUserId,
      installationId: push.installationId,
      deliveryId: push.deliveryId,
      repositoryId: push.repositoryId,
      repositoryFullName: push.repositoryFullName,
      commitSha: push.headSha,
    }),
    store,
  );

  // A changed price reaches everyone whose agents have the skill.
  await notify(report, push.ownerId);

  return { check: summariseReport(report), emailParagraphs: reportEmailParagraphs(report) };
}
