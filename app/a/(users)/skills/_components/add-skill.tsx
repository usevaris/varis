"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Check, ChevronRight, FolderUp, GitBranch, X } from "lucide-react";
import { type DragEvent, useEffect, useRef, useState } from "react";
import { Button } from "@/app/_shared/components/button";
import { Loader } from "@/app/_shared/components/loader";
import { Modal } from "@/app/_shared/components/modal";
import { githubLinkCallbackUrl } from "@/lib/auth/github";
import { githubConnectHref } from "@/lib/github/connect-paths";
import type { SetupState } from "@/lib/skills/dashboard/dashboard";
import {
  canPickDirectory,
  folderFromDrop,
  folderFromInput,
  pickDirectory,
  type PickedFolder,
} from "@/lib/skills/upload/pick-folder";
import type { UploadResult } from "@/lib/skills/upload/upload";
import { uploadProblems } from "@/lib/skills/upload/upload-files";
import { browserClient } from "@/lib/supabase/client";
import { prepareSkillUploadAction, publishSkillUploadAction } from "../actions";

const SKILLS_PATH = "/a/skills";

// Add a skill: the one dialog where a skill is added. It's an upload by
// default: drop the skill's folder anywhere on it, or choose the folder.
// Folders only.
// Below the upload sits the other way, a GitHub repository, which takes the
// creator through linking GitHub, installing the app, and adding
// repositories.
//
// An upload runs in the same space, start to finish:
//
//   ready       the drop area, and the GitHub option under it
//   reading     the folder is being read
//   review      what's in it, and anything that stops it, checked here first
//   uploading   each file straight to Storage, with progress
//   publishing  the server publishes it through the pipeline a push runs
//   done        what happened to each skill, in the check run's words
//
// The upload itself is in lib/skills/upload/upload.ts; reading folders, and why
// Chrome uses showDirectoryPicker, in lib/skills/upload/pick-folder.ts.

type Step =
  | { kind: "ready"; message: string | null }
  | { kind: "reading" }
  | { kind: "review"; folder: PickedFolder }
  | { kind: "uploading"; done: number; total: number }
  | { kind: "publishing" }
  | { kind: "done"; result: UploadResult }
  | { kind: "failed"; problems: string[] };

/** Files sent to Storage at once. */
const UPLOAD_CONCURRENCY = 4;

/**
 * The dialog alone; the page owns whether it's open, so it can hide its own
 * Add a skill button and About card behind it.
 */
export function AddSkill({ setup, open, onClose }: {
  setup: SetupState;
  open: boolean;
  onClose: () => void;
}) {
  const [step, setStep] = useState<Step>({ kind: "ready", message: null });
  const [over, setOver] = useState(false);
  const queryClient = useQueryClient();
  const busy = step.kind === "reading" || step.kind === "uploading" ||
    step.kind === "publishing";
  const ready = step.kind === "ready";
  const reset = () => setStep({ kind: "ready", message: null });

  function close() {
    if (busy) return;
    onClose();
    reset();
  }

  /** Reads a folder, then shows what's in it, or why it can't be used. */
  async function read(source: () => Promise<PickedFolder | string | null>) {
    setStep({ kind: "reading" });
    try {
      const picked = await source();
      if (picked === null) reset();
      else if (typeof picked === "string") {
        setStep({ kind: "ready", message: picked });
      } else setStep({ kind: "review", folder: picked });
    } catch {
      setStep({
        kind: "ready",
        message: "That folder couldn't be read. Try again.",
      });
    }
  }

  // The whole dialog takes a drop while it's ready for one.
  const dropTarget = ready
    ? {
      onDragOver: (event: DragEvent) => {
        event.preventDefault();
        setOver(true);
      },
      onDragLeave: (event: DragEvent) => {
        if (
          !event.currentTarget.contains(event.relatedTarget as Node | null)
        ) setOver(false);
      },
      onDrop: (event: DragEvent) => {
        event.preventDefault();
        setOver(false);
        const items = event.dataTransfer.items;
        read(() => folderFromDrop(items));
      },
    }
    : {};

  async function publish(folder: PickedFolder) {
    const entries = folder.files.map((f) => ({
      path: f.path,
      size: f.file.size,
    }));
    setStep({ kind: "uploading", done: 0, total: entries.length });

    // 1. A signed upload URL for each file.
    const prepared = await prepareSkillUploadAction(entries);
    if (!prepared.ok) {
      return setStep({ kind: "failed", problems: prepared.problems });
    }

    // 2. Each file straight to Storage, never through Varis.
    const bucket = browserClient().storage.from("skills");
    const byPath = new Map(folder.files.map((f) => [f.path, f.file]));
    let done = 0;
    for (let i = 0; i < prepared.files.length; i += UPLOAD_CONCURRENCY) {
      const batch = prepared.files.slice(i, i + UPLOAD_CONCURRENCY);
      const failed = (await Promise.all(batch.map(async (f) => {
        const { error } = await bucket.uploadToSignedUrl(
          f.key,
          f.token,
          byPath.get(f.path)!,
        );
        done += 1;
        setStep({ kind: "uploading", done, total: prepared.files.length });
        return error ? f.path : null;
      }))).find((path) => path !== null);
      if (failed) {
        return setStep({
          kind: "failed",
          problems: [
            `${failed} didn't upload. Check your connection, then try again.`,
          ],
        });
      }
    }

    // 3. Publish what's staged.
    setStep({ kind: "publishing" });
    const published = await publishSkillUploadAction({
      uploadId: prepared.uploadId,
      folderName: folder.folderName,
      files: entries,
    });
    if (!published.ok) {
      return setStep({ kind: "failed", problems: published.problems });
    }
    setStep({ kind: "done", result: published.result });
    queryClient.invalidateQueries({ queryKey: ["skills"] });
  }

  return (
    <Modal open={open} onClose={close} size="wide">
      <div
        {...dropTarget}
        className="border border-line bg-bg p-10 flex flex-col gap-10"
      >
        <div className="flex items-start justify-between gap-6">
          <div className="flex flex-col gap-2">
            <h2 className="text-xl font-medium">Add a skill</h2>
            <p className="text-sm text-fg/70">
              Upload the skill&apos;s folder, the one with SKILL.md in it, or a
              folder holding several. Uploading it again publishes a new version
              to every agent that has it.
            </p>
          </div>
          {!busy && (
            <button
              type="button"
              onClick={close}
              aria-label="Close"
              className="-mr-3 -mt-2 p-2 text-fg/50 hover:text-fg hover:bg-fg/5 cursor-pointer"
            >
              <X className="size-4" />
            </button>
          )}
        </div>

        {step.kind === "ready" && (
          <DropArea
            over={over}
            message={step.message}
            onChoose={() => read(pickDirectory)}
            onInput={(list) => read(async () => folderFromInput(list))}
          />
        )}
        {step.kind === "reading" && <Working label="Reading the folder…" />}
        {step.kind === "review" && (
          <Review
            folder={step.folder}
            onBack={reset}
            onPublish={() =>
              publish(step.folder).catch(() =>
                setStep({
                  kind: "failed",
                  problems: [
                    "Something went wrong while publishing. Try again.",
                  ],
                })
              )}
          />
        )}
        {step.kind === "uploading" && (
          <Uploading done={step.done} total={step.total} />
        )}
        {step.kind === "publishing" && (
          <Working
            label="Publishing…"
            detail="Checking each skill and storing its version."
          />
        )}
        {step.kind === "done" && (
          <Result result={step.result} onAgain={reset} onClose={close} />
        )}
        {step.kind === "failed" && (
          <div className="flex flex-col gap-8">
            <Problems problems={step.problems} />
            <div className="flex justify-end">
              <Button variant="secondary" onClick={reset}>Try again</Button>
            </div>
          </div>
        )}

        {ready && <GitHubOption setup={setup} />}
      </div>
    </Modal>
  );
}

// PIECES -------------------------------------------------------------------------

/**
 * The upload area. Choosing opens showDirectoryPicker where the browser has
 * it, otherwise a folder input, which Safari and Firefox open without
 * asking.
 */
function DropArea({ over, message, onChoose, onInput }: {
  over: boolean;
  message: string | null;
  onChoose: () => void;
  onInput: (list: FileList) => void;
}) {
  const input = useRef<HTMLInputElement>(null);

  // React doesn't know webkitdirectory, so it's set on the element itself.
  useEffect(() => {
    input.current?.setAttribute("webkitdirectory", "");
  }, []);

  return (
    <div className="flex flex-col gap-3">
      <div
        className={`flex flex-col items-center justify-center gap-5 px-8 py-20 text-center transition-colors duration-[80ms] ${
          over ? "bg-brand/10" : "bg-fg/3"
        }`}
      >
        <FolderUp
          className={`size-8 ${over ? "text-brand" : "text-fg/35"}`}
          aria-hidden
        />
        <div className="flex flex-col gap-1">
          <p className="text-base font-medium">
            {over ? "Let go to read it" : "Drop a skill folder here"}
          </p>
          <p className="text-sm text-fg/60">Up to 1 MB a file, 5 MB a skill.</p>
        </div>
        <Button
          variant="secondary"
          onClick={() => (canPickDirectory()
            ? onChoose()
            : input.current?.click())}
        >
          Choose a folder
        </Button>
        <input
          ref={input}
          type="file"
          multiple
          className="hidden"
          onChange={(event) => {
            const list = event.target.files;
            if (list && list.length > 0) onInput(list);
            event.target.value = "";
          }}
        />
      </div>
      {message && <p className="text-sm text-danger">{message}</p>}
    </div>
  );
}

/**
 * Publishing from GitHub, as far as the creator has got: link the account
 * they push with, then install the app, then add repositories.
 */
function GitHubOption({ setup }: { setup: SetupState }) {
  const [opening, setOpening] = useState(false);
  const installed = setup.installations.length > 0;
  const description = !setup.githubLinked
    ? "Link the GitHub account you push with, then pick repositories. Every push to the default branch publishes."
    : installed
    ? `Connected to ${
      setup.installations.map((i) => i.login).join(", ")
    }. Every push to the default branch publishes.`
    : "Pick the repositories that hold your skills. Varis only reads them; every push publishes.";

  async function go() {
    setOpening(true);
    if (setup.githubLinked) {
      window.location.assign(githubConnectHref(SKILLS_PATH));
      return;
    }
    const { error } = await browserClient().auth.linkIdentity({
      provider: "github",
      options: {
        redirectTo: githubLinkCallbackUrl(window.location.origin, SKILLS_PATH),
      },
    });
    // On success the browser is already leaving for GitHub.
    if (error) setOpening(false);
  }

  return (
    <button
      type="button"
      onClick={go}
      disabled={opening}
      className="group flex items-center gap-4 p-4 text-left bg-fg/3 hover:bg-fg/6 transition-colors duration-[80ms] cursor-pointer disabled:cursor-wait"
    >
      <span className="flex size-10 shrink-0 items-center justify-center bg-bg text-fg/80">
        {opening
          ? <Loader className="size-5" />
          : <GitBranch className="size-5" />}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="text-sm font-medium">Add a GitHub repository</span>
        <span className="text-xs text-fg/60">{description}</span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-fg/40 transition-transform duration-[80ms] group-hover:translate-x-0.5" />
    </button>
  );
}

function Working({ label, detail }: { label: string; detail?: string }) {
  return (
    <div
      className="flex flex-col items-center gap-3 py-20 text-center"
      role="status"
    >
      <Loader className="size-7 text-brand" />
      <p className="text-sm">{label}</p>
      {detail && <p className="text-xs text-fg/60">{detail}</p>}
    </div>
  );
}

function Uploading({ done, total }: { done: number; total: number }) {
  const percent = total === 0 ? 0 : Math.round((done / total) * 100);
  return (
    <div className="flex flex-col gap-3 py-16" role="status">
      <div className="flex items-center justify-between text-sm">
        <span className="flex items-center gap-2">
          <Loader className="size-4 text-brand" /> Sending files
        </span>
        <span className="text-fg/60 tabular-nums">{done} of {total}</span>
      </div>
      <div className="h-1 w-full bg-fg/8">
        <div
          className="h-full bg-brand transition-[width] duration-200"
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  );
}

function Review(
  { folder, onBack, onPublish }: {
    folder: PickedFolder;
    onBack: () => void;
    onPublish: () => void;
  },
) {
  const entries = folder.files.map((f) => ({
    path: f.path,
    size: f.file.size,
  }));
  const problems = uploadProblems(entries);
  const bytes = entries.reduce((sum, f) => sum + f.size, 0);
  const skills =
    entries.filter((f) => f.path === "SKILL.md" || f.path.endsWith("/SKILL.md"))
      .length;
  const blocked = problems.length > 0 || skills === 0;

  return (
    <div className="flex flex-col gap-8">
      <div className="flex items-center gap-4 bg-fg/3 p-5">
        <span className="flex size-10 shrink-0 items-center justify-center bg-bg text-fg/80">
          <FolderUp className="size-5" />
        </span>
        <div className="flex min-w-0 flex-col gap-1">
          <p className="truncate text-sm font-medium">{folder.folderName}</p>
          <p className="text-xs text-fg/60">
            {entries.length} {entries.length === 1 ? "file" : "files"},{" "}
            {formatSize(bytes)}
            {skills > 0 && `, ${skills} ${skills === 1 ? "skill" : "skills"}`}
          </p>
        </div>
      </div>
      {skills === 0 && (
        <p className="text-sm text-danger">
          No SKILL.md in this folder. Varis publishes each folder that holds
          one.
        </p>
      )}
      {problems.length > 0 && <Problems problems={problems} />}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onBack}>Choose another</Button>
        <Button disabled={blocked} onClick={onPublish}>Publish</Button>
      </div>
    </div>
  );
}

function Result(
  { result, onAgain, onClose }: {
    result: UploadResult;
    onAgain: () => void;
    onClose: () => void;
  },
) {
  return (
    <div className="flex flex-col gap-8">
      <p
        className={`text-sm ${
          result.conclusion === "failure" ? "text-danger" : "text-fg/80"
        }`}
      >
        {result.title}
      </p>
      <ul className="flex flex-col gap-6">
        {result.skills.map((skill) => (
          <li key={skill.folder || skill.name} className="flex gap-3">
            <span
              className={`mt-0.5 flex size-5 shrink-0 items-center justify-center ${
                skill.problem
                  ? "bg-danger/12 text-danger"
                  : "bg-success/12 text-success"
              }`}
            >
              {skill.problem
                ? <X className="size-3" aria-label="Not published" />
                : <Check className="size-3" aria-label="Published" />}
            </span>
            <div className="flex min-w-0 flex-col gap-1">
              <p className="text-sm font-medium">{skill.name}</p>
              <p className="text-sm text-fg/70">{plain(skill.text)}</p>
              {skill.notices.map((notice) => (
                <p key={notice} className="text-xs text-fg/50">
                  {plain(notice)}
                </p>
              ))}
            </div>
          </li>
        ))}
      </ul>
      {result.warnings.length > 0 && (
        <div className="flex flex-col gap-1">
          {result.warnings.map((w) => (
            <p key={w} className="text-xs text-warning">{plain(w)}</p>
          ))}
        </div>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onAgain}>Upload another</Button>
        <Button onClick={onClose}>Done</Button>
      </div>
    </div>
  );
}

function Problems({ problems }: { problems: string[] }) {
  return (
    <ul className="flex flex-col gap-2">
      {problems.slice(0, 6).map((p) => (
        <li key={p} className="text-sm text-danger">{plain(p)}</li>
      ))}
      {problems.length > 6 && (
        <li className="text-sm text-danger">And {problems.length - 6} more.</li>
      )}
    </ul>
  );
}

/** The check run's words are Markdown; here, code spans read as plain text. */
function plain(text: string): string {
  return text.replaceAll("`", "");
}

function formatSize(bytes: number): string {
  return bytes < 1_048_576
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1_048_576).toFixed(1)} MB`;
}
