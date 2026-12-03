"use server";

import { revalidatePath } from "next/cache";
import {
  deprecateSkill,
  type SkillDetail,
  skillDetail,
  type SkillsOverview,
  skillsOverview,
} from "@/lib/skills/dashboard/dashboard";
import {
  approveSkillLinks,
  declineSkillLinks,
  disconnectSkillRepository,
} from "@/lib/skills/dashboard/source-links";
import { resolveActor } from "@/lib/supabase/actor";
import {
  type PreparedUpload,
  prepareUpload,
  type PublishedUpload,
  publishUpload,
} from "@/lib/skills/upload/upload";
import type { UploadFileEntry } from "@/lib/skills/upload/upload-files";

// /a/skills, on the server. Each action resolves the signed-in user and their
// owner from the session (resolveActor); nothing trusts the browser for who
// is asking. The work itself lives in lib/skills.

export type ActionResult = { ok: true } | { ok: false; error: string };

// READS --------------------------------------------------------------------------

export async function skillsOverviewAction(): Promise<SkillsOverview> {
  const resolved = await resolveActor();
  if (!resolved.ok) throw new Error(resolved.error);
  return skillsOverview(resolved.actor);
}

export async function skillDetailAction(
  skillId: string,
): Promise<SkillDetail | null> {
  const resolved = await resolveActor();
  if (!resolved.ok) throw new Error(resolved.error);
  return skillDetail(resolved.actor, skillId);
}

// SOURCES AND RETIRING -----------------------------------------------------------

const REFUSALS: Record<string, string> = {
  not_found: "That's no longer there. Refresh the page.",
  forbidden: "You aren't a member of this workspace.",
  already_linked:
    "Another repository already publishes this skill. Disconnect it first.",
  linked:
    "A repository publishes this skill. Delete its folder and push to retire it.",
};

async function run(
  work: (
    actor: { userId: string; ownerId: string },
  ) => Promise<{ ok: true } | { ok: false; reason: string }>,
): Promise<ActionResult> {
  const resolved = await resolveActor();
  if (!resolved.ok) return { ok: false, error: resolved.error };
  const result = await work(resolved.actor);
  revalidatePath("/a/skills");
  return result.ok
    ? { ok: true }
    : { ok: false, error: REFUSALS[result.reason] ?? "Something went wrong." };
}

/**
 * Lets repositories take over dashboard skills, one or all at once, and
 * publishes their pushes.
 */
export async function approveSkillLinksAction(
  requestIds: number[],
): Promise<ActionResult> {
  return run((actor) => approveSkillLinks(actor, requestIds));
}

/** Keeps the skills on the dashboard; the repositories' copies keep failing. */
export async function declineSkillLinksAction(
  requestIds: number[],
): Promise<ActionResult> {
  return run((actor) => declineSkillLinks(actor, requestIds));
}

/** Hands a repository's skill to the dashboard, history intact. */
export async function disconnectSkillRepositoryAction(
  skillId: string,
): Promise<ActionResult> {
  return run((actor) => disconnectSkillRepository(actor, skillId));
}

/** Retires a dashboard skill. */
export async function deprecateSkillAction(
  skillId: string,
): Promise<ActionResult> {
  return run((actor) => deprecateSkill(actor, skillId));
}

// UPLOADING ----------------------------------------------------------------------

/**
 * Step one of an upload: checks the folder's file list and returns a signed
 * upload URL for each file, so the browser sends the files straight to
 * Storage (lib/skills/upload/upload.ts).
 */
export async function prepareSkillUploadAction(
  files: UploadFileEntry[],
): Promise<PreparedUpload> {
  const resolved = await resolveActor();
  if (!resolved.ok) return { ok: false, problems: [resolved.error] };
  return prepareUpload(resolved.actor, files);
}

/** Step two: publishes the staged files through the pipeline a push runs. */
export async function publishSkillUploadAction(
  args: { uploadId: string; folderName: string; files: UploadFileEntry[] },
): Promise<PublishedUpload> {
  const resolved = await resolveActor();
  if (!resolved.ok) return { ok: false, problems: [resolved.error] };
  const published = await publishUpload(resolved.actor, args);
  revalidatePath("/a/skills");
  return published;
}
