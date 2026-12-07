import "server-only";
import { randomUUID } from "node:crypto";
import { reportError } from "@/lib/error-reporting";
import { adminClient } from "@/lib/supabase/admin";
import { gitBlobSha } from "../publishing/hashes";
import { notifyPriceChanges } from "../publishing/price-notices";
import {
  type PipelineReport,
  publishSkills,
  type SkillSource,
} from "../publishing/pipeline";
import {
  isProblem,
  type ReportConclusion,
  skillOutcomeText,
  summariseReport,
} from "../publishing/report";
import {
  SKILLS_BUCKET,
  SkillVersionConflictError,
  storageKey,
  supabaseSkillStore,
} from "../publishing/store";
import {
  normaliseRootName,
  type UploadFileEntry,
  uploadProblems,
} from "./upload-files";

// Publishing a skill uploaded on /a/skills (U1). Two steps, because the
// files can't pass through Varis: Vercel caps a request body at 4.5 MB and a
// server action at 1 MB, and a skill may be 5 MB.
//
//   1. prepareUpload: the browser sends the list of paths and sizes. Varis
//      checks it and returns one signed upload URL per file, each good for
//      one file at one key in the staging prefix for 2 hours. The browser
//      sends the files straight to Storage.
//   2. publishUpload: Varis reads the staged files back, gives each the Git
//      blob SHA Git would, so an upload and a push hash alike, and runs the
//      same pipeline as a push. Then it deletes the staged files.
//
// THE STAGING PREFIX. Published versions live at `<skill id>/versions/...`.
// Uploads wait at `uploads/<owner id>/<upload id>/...`, which agents never
// read. The owner comes from the session, so one owner's upload ID can't
// reach another's files. A job deletes whatever is left after 24 hours
// (pruneStaleUploads), for uploads abandoned halfway.

type Actor = { userId: string; ownerId: string };

export const UPLOAD_PREFIX = "uploads/";

/** How many files are signed, read, or deleted at once. */
const CONCURRENCY = 8;

const UPLOAD_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function stagingPrefix(ownerId: string, uploadId: string): string {
  return `${UPLOAD_PREFIX}${ownerId}/${uploadId}/`;
}

// PREPARING ----------------------------------------------------------------------

export type PreparedUpload =
  | {
    ok: true;
    uploadId: string;
    files: { path: string; key: string; token: string }[];
  }
  | { ok: false; problems: string[] };

/** Checks the list and signs one upload URL per file. Writes nothing. */
export async function prepareUpload(
  actor: Actor,
  files: UploadFileEntry[],
): Promise<PreparedUpload> {
  const problems = uploadProblems(files);
  if (problems.length > 0) return { ok: false, problems };

  const uploadId = randomUUID();
  const prefix = stagingPrefix(actor.ownerId, uploadId);
  const bucket = adminClient().storage.from(SKILLS_BUCKET);
  const signed = await inBatches(files, async (file) => {
    const key = storageKey(prefix, file.path);
    const { data, error } = await bucket.createSignedUploadUrl(key);
    if (error) throw new Error(`signing an upload failed: ${error.message}`);
    return { path: file.path, key, token: data.token };
  });
  return { ok: true, uploadId, files: signed };
}

// PUBLISHING ---------------------------------------------------------------------

/** What the upload page shows: the check run's words, one skill at a time. */
export type UploadResult = {
  conclusion: ReportConclusion;
  title: string;
  skills: {
    name: string;
    folder: string;
    text: string;
    problem: boolean;
    notices: string[];
  }[];
  warnings: string[];
};

export type PublishedUpload = { ok: true; result: UploadResult } | {
  ok: false;
  problems: string[];
};

/**
 * Publishes the staged files of `uploadId`. `files` names them; each is read
 * back from Storage, so nothing about their content is taken from the
 * browser. The staged files are deleted afterwards, whatever happened.
 */
export async function publishUpload(
  actor: Actor,
  args: { uploadId: string; folderName: string; files: UploadFileEntry[] },
): Promise<PublishedUpload> {
  if (!UPLOAD_ID.test(args.uploadId)) {
    return { ok: false, problems: ["That upload isn't valid. Upload again."] };
  }
  const problems = uploadProblems(args.files);
  if (problems.length > 0) return { ok: false, problems };

  const prefix = stagingPrefix(actor.ownerId, args.uploadId);
  const keys = args.files.map((f) => storageKey(prefix, f.path));
  try {
    const staged = await readStaged(prefix, args.files);
    if ("missing" in staged) {
      return {
        ok: false,
        problems: [
          `\`${staged.missing}\` didn't finish uploading. Upload the folder again.`,
        ],
      };
    }

    const source = uploadSource(
      actor,
      normaliseRootName(args.folderName),
      staged.files,
    );
    let report: PipelineReport;
    try {
      report = await publishSkills(source, supabaseSkillStore);
    } catch (error) {
      // Another run published one of these skills between this run's read
      // and its write. Run once more against the new state, as a push's
      // retry would.
      if (!(error instanceof SkillVersionConflictError)) throw error;
      report = await publishSkills(source, supabaseSkillStore);
    }
    // A changed price reaches everyone whose agents have the skill.
    await notifyPriceChanges(report, actor.ownerId);
    return { ok: true, result: toUploadResult(report) };
  } finally {
    // Best effort: the creator's result matters more than the cleanup, and
    // the pruning job deletes anything left behind.
    await removeObjects(keys).catch((error) =>
      reportError(error, {
        where: "skills.remove_staged_upload",
        ownerId: actor.ownerId,
      })
    );
  }
}

type StagedFile = { path: string; bytes: Uint8Array };

/** Every staged file's bytes, or the first path that never arrived. */
async function readStaged(
  prefix: string,
  files: UploadFileEntry[],
): Promise<{ files: StagedFile[] } | { missing: string }> {
  const bucket = adminClient().storage.from(SKILLS_BUCKET);
  const read = await inBatches(files, async (file) => {
    const { data, error } = await bucket.download(
      storageKey(prefix, file.path),
    );
    if (error) return { path: file.path, bytes: null };
    return { path: file.path, bytes: new Uint8Array(await data.arrayBuffer()) };
  });
  const missing = read.find((f) => f.bytes === null);
  if (missing) return { missing: missing.path };
  return { files: read as StagedFile[] };
}

/**
 * The staged files as the pipeline's source. A browser can't say whether a
 * file is executable, so a file that starts with `#!` is taken to be: a
 * shebang means it's meant to be run, and agents run scripts that way.
 */
export function uploadSource(
  actor: Actor,
  rootName: string,
  files: StagedFile[],
): SkillSource {
  const bySha = new Map<string, Uint8Array>();
  const entries = files.map((f) => {
    const blobSha = gitBlobSha(f.bytes);
    bySha.set(blobSha, f.bytes);
    const executable = f.bytes[0] === 0x23 && f.bytes[1] === 0x21;
    return {
      path: f.path,
      blobSha,
      size: f.bytes.length,
      mode: executable ? "100755" : "100644",
    };
  });
  return {
    kind: "upload",
    ownerId: actor.ownerId,
    publisherUserId: actor.userId,
    rootName,
    files: entries,
    folderTreeShas: null,
    readBlob: async (sha) => {
      const bytes = bySha.get(sha);
      if (!bytes) throw new Error(`no uploaded file has blob ${sha}`);
      return bytes;
    },
    github: null,
  };
}

/** The report in the check run's words, kept as structure for the page. */
export function toUploadResult(report: PipelineReport): UploadResult {
  const summary = summariseReport(report);
  const title = summary.title === "No skills found"
    ? "No skills found: Varis publishes each folder that holds a SKILL.md"
    : summary.title;
  return {
    conclusion: summary.conclusion,
    title,
    skills: report.skills.map((s) => ({
      name: s.name,
      folder: s.folder,
      text: skillOutcomeText(s),
      problem: isProblem(s),
      notices: s.notices,
    })),
    warnings: report.warnings,
  };
}

// PRUNING ------------------------------------------------------------------------

/**
 * Deletes staged files older than 24 hours: uploads abandoned before
 * publishing. Storage objects can't be deleted with SQL, so the database
 * names them (public.stale_skill_uploads) and the Storage API removes them.
 * Returns how many it deleted.
 */
export async function pruneStaleUploads(): Promise<number> {
  const { data, error } = await adminClient().rpc("stale_skill_uploads", {
    arg_limit: 1000,
  });
  if (error) throw new Error(`stale_skill_uploads failed: ${error.code}`);
  const keys = (data ?? []) as string[];
  await removeObjects(keys);
  return keys.length;
}

/** Removes objects, 100 to a request. */
async function removeObjects(keys: string[]): Promise<void> {
  const bucket = adminClient().storage.from(SKILLS_BUCKET);
  for (let i = 0; i < keys.length; i += 100) {
    const { error } = await bucket.remove(keys.slice(i, i + 100));
    if (error) {
      throw new Error(`removing staged uploads failed: ${error.message}`);
    }
  }
}

/** Runs `work` on every item, CONCURRENCY at a time, keeping their order. */
async function inBatches<T, R>(
  items: T[],
  work: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  for (let i = 0; i < items.length; i += CONCURRENCY) {
    results.push(
      ...await Promise.all(items.slice(i, i + CONCURRENCY).map(work)),
    );
  }
  return results;
}
