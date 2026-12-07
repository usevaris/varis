import "server-only";
import { discoverSkills } from "@/lib/skills/publishing/discover";
import { adminClient } from "@/lib/supabase/admin";
import { githubRequest, installationToken } from "./api";
import { branchHead, readCommitTree } from "./repository";

// The connect-time scan (L3): right after a creator connects GitHub, find
// skills in the connected repositories whose names match skills the owner
// published from the dashboard, and ask the owner, on /a/skills, whether
// each repository may update them. Without it, the owner would hear only
// when a push failed its check run.
//
//   1. The owner's live dashboard skills, by name. None, the usual case, and
//      the scan stops before calling GitHub.
//   2. Each repository the installation can read: its default branch's head
//      commit and file list. No file is downloaded; discovery needs only
//      paths.
//   3. Each match is recorded as a finished push (record_github_scan) and a
//      link request points at it. Approving reopens that push, so the
//      repository's copy publishes through the usual path. A match the owner
//      already declined for that repository isn't asked again.
//
// Best effort, after the creator is back on the dashboard: a failure costs
// the early prompt, never the connection, and the first push still asks.

/** Repositories read at most: 3 pages of 100. */
const MAX_REPOSITORY_PAGES = 3;

type Repository = {
  id: number;
  full_name: string;
  default_branch: string;
  archived: boolean;
};

export type ScanResult = { repositoriesRead: number; requested: number };

export async function scanInstallationForSkillLinks(args: {
  ownerId: string;
  userId: string;
  installationId: number;
}): Promise<ScanResult> {
  // 1. Live dashboard skills, and the repositories each was already declined for.
  const dashboardSkills = await liveDashboardSkills(args.ownerId);
  if (dashboardSkills.size === 0) return { repositoriesRead: 0, requested: 0 };
  const sender = await githubSender(args.userId);
  if (!sender) return { repositoriesRead: 0, requested: 0 };

  // 2. Every repository the installation can read.
  const token = await installationToken(args.installationId);
  const repositories = await installationRepositories(token);

  let requested = 0;
  for (const repository of repositories) {
    if (repository.archived) continue;
    const ref = `refs/heads/${repository.default_branch}`;
    const headSha = await branchHead(token, repository.full_name, ref);
    const tree = await readCommitTree(token, repository.full_name, headSha);
    // A list GitHub cut short can't be trusted to name every skill.
    if (tree.truncated) continue;

    const { skills } = discoverSkills(
      tree.entries.filter((e) => e.type === "blob").map((e) => ({
        path: e.path,
        blobSha: e.sha,
        size: e.size ?? 0,
        mode: e.mode,
      })),
      repository.full_name.split("/")[1].toLowerCase(),
    );
    const matches = skills
      .map((s) => s.name)
      .filter((name) =>
        dashboardSkills.has(name) &&
        !dashboardSkills.get(name)!.has(repository.id)
      );
    if (matches.length === 0) continue;

    // 3. One recorded push for this commit, and a request for each match.
    const deliveryId = await recordScan({
      ...args,
      repository,
      ref,
      headSha,
      sender,
    });
    if (!deliveryId) {
      return { repositoriesRead: repositories.length, requested };
    }
    for (const name of matches) {
      const { error } = await adminClient().rpc("request_skill_link", {
        arg_owner_id: args.ownerId,
        arg_name: name,
        arg_delivery_id: deliveryId,
      });
      if (error) throw new Error(`request_skill_link failed: ${error.code}`);
      requested += 1;
    }
  }
  return { repositoriesRead: repositories.length, requested };
}

/**
 * The owner's live dashboard skills, by name, each with the repositories a
 * link was already declined for, so the scan doesn't ask again.
 */
async function liveDashboardSkills(
  ownerId: string,
): Promise<Map<string, Set<number>>> {
  const db = adminClient();
  const { data: skills, error } = await db
    .from("skills").select("id, name")
    .eq("owner_id", ownerId).is("github_repository_id", null).is(
      "deprecated_at",
      null,
    )
    .overrideTypes<{ id: string; name: string }[], { merge: false }>();
  if (error) throw new Error(`skills read failed: ${error.code}`);
  const byName = new Map(
    (skills ?? []).map((s) => [s.name, new Set<number>()]),
  );
  if (byName.size === 0) return byName;

  // Each declined request with its push read upwards, for the repository.
  const names = new Map((skills ?? []).map((s) => [s.id, s.name]));
  const { data: declined, error: declinedError } = await db
    .from("skill_link_requests")
    .select("skill_id, github_deliveries (repository_id)")
    .in("skill_id", [...names.keys()]).eq("status", "declined")
    .overrideTypes<
      { skill_id: string; github_deliveries: { repository_id: number } }[],
      { merge: false }
    >();
  if (declinedError) {
    throw new Error(`skill_link_requests read failed: ${declinedError.code}`);
  }
  for (const d of declined ?? []) {
    byName.get(names.get(d.skill_id)!)?.add(d.github_deliveries.repository_id);
  }
  return byName;
}

/** The connecting member's GitHub account, from their linked identity. */
async function githubSender(
  userId: string,
): Promise<{ id: number; login: string } | null> {
  const { data, error } = await adminClient().auth.admin.getUserById(userId);
  if (error) throw new Error(`auth user read failed: ${error.message}`);
  const identity = data.user?.identities?.find((i) => i.provider === "github");
  const login = identity?.identity_data?.user_name;
  // provider_id is GitHub's numeric user ID, the one pushes name as sender.
  const id = Number(
    identity?.identity_data?.provider_id ?? identity?.identity_data?.sub,
  );
  return identity && typeof login === "string" && Number.isSafeInteger(id)
    ? { id, login }
    : null;
}

async function installationRepositories(token: string): Promise<Repository[]> {
  const all: Repository[] = [];
  for (let page = 1; page <= MAX_REPOSITORY_PAGES; page++) {
    const list = await githubRequest<{ repositories: Repository[] }>(
      `/installation/repositories?per_page=100&page=${page}`,
      { token },
    );
    all.push(...list.repositories);
    if (list.repositories.length < 100) break;
  }
  return all;
}

async function recordScan(args: {
  userId: string;
  installationId: number;
  repository: Repository;
  ref: string;
  headSha: string;
  sender: { id: number; login: string };
}): Promise<string | null> {
  const { data, error } = await adminClient().rpc("record_github_scan", {
    arg_installation_id: args.installationId,
    arg_repository_id: args.repository.id,
    arg_repository_full_name: args.repository.full_name,
    arg_head_sha: args.headSha,
    arg_ref: args.ref,
    arg_sender_github_id: args.sender.id,
    arg_sender_login: args.sender.login,
    arg_publisher_user_id: args.userId,
  });
  if (error) throw new Error(`record_github_scan failed: ${error.code}`);
  return (data as string | null) ?? null;
}
