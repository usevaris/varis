"use client";

import { useQueryClient } from "@tanstack/react-query";
import {
  Check,
  ChevronRight,
  FolderUp,
  GitBranch,
  TriangleAlert,
  X,
} from "lucide-react";
import { type DragEvent, useEffect, useRef, useState } from "react";
import { Button } from "@/app/_shared/components/button";
import { Loader } from "@/app/_shared/components/loader";
import { Modal } from "@/app/_shared/components/modal";
import { githubLinkCallbackUrl } from "@/lib/auth/github";
import { githubConnectHref } from "@/lib/github/connect-paths";
import type { SetupState } from "@/lib/skills/dashboard/dashboard";
import {
  inspectFolder,
  type Inspection,
  type TreeNode,
} from "@/lib/skills/upload/inspect-folder";
import {
  canPickDirectory,
  folderFromDrop,
  folderFromInput,
  pickDirectory,
  type PickedFolder,
} from "@/lib/skills/upload/pick-folder";
import type { UploadResult } from "@/lib/skills/upload/upload";
import { browserClient } from "@/lib/supabase/client";
import { prepareSkillUploadAction, publishSkillUploadAction } from "../actions";
import { FileTree, StatusIcon } from "./upload/file-tree";
import { FileViewer, formatSize } from "./upload/file-viewer";

const SKILLS_PATH = "/a/skills";

// Add a skill: the one dialog where a skill is added, as large as the
// service editor.
//
//   start      drop a folder anywhere on the dialog, or choose one; the
//              other way, a GitHub repository, sits under the drop area
//   workspace  the folder as an editor: its files and folders on the left,
//              the one picked open on the right. Skill folders carry a green
//              check; anything that breaks a rule, such as a skill nested in
//              another, a warning, worked out by the pipeline's own checks
//              (lib/skills/upload/inspect-folder.ts). Publish sends it.
//   sending    each file straight to Storage, then the server publishes it
//              through the pipeline a push runs
//   done       what happened to each skill, in the check run's words
//
// Folders only. Why choosing uses showDirectoryPicker in Chrome is in
// lib/skills/upload/pick-folder.ts; the upload itself in upload.ts.

type Step =
  | { kind: "start"; message: string | null }
  | { kind: "reading" }
  | { kind: "workspace"; folder: PickedFolder; inspection: Inspection }
  | { kind: "uploading"; folder: PickedFolder; done: number; total: number }
  | { kind: "publishing"; folder: PickedFolder }
  | { kind: "done"; folder: PickedFolder; result: UploadResult }
  | { kind: "failed"; problems: string[] };

/** Files sent to Storage at once. */
const UPLOAD_CONCURRENCY = 4;

/**
 * The dialog alone; the page owns whether it's open, so it can hide its own
 * Add a skill button and About card behind it.
 */
export function AddSkill(
  { setup, open, onClose }: {
    setup: SetupState;
    open: boolean;
    onClose: () => void;
  },
) {
  const [step, setStep] = useState<Step>({ kind: "start", message: null });
  const [over, setOver] = useState(false);
  const queryClient = useQueryClient();
  const busy = step.kind === "reading" || step.kind === "uploading" ||
    step.kind === "publishing";
  const reset = () => setStep({ kind: "start", message: null });

  function close() {
    if (busy) return;
    onClose();
    reset();
  }

  /** Reads a folder and inspects it, or says why it can't be used. */
  async function read(source: () => Promise<PickedFolder | string | null>) {
    setStep({ kind: "reading" });
    try {
      const picked = await source();
      if (picked === null) return reset();
      if (typeof picked === "string") {
        return setStep({ kind: "start", message: picked });
      }
      setStep({
        kind: "workspace",
        folder: picked,
        inspection: await inspectFolder(picked),
      });
    } catch {
      setStep({
        kind: "start",
        message: "That folder couldn't be read. Try again.",
      });
    }
  }

  // The whole dialog takes a drop on the start screen.
  const dropTarget = step.kind === "start"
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
    setStep({ kind: "uploading", folder, done: 0, total: entries.length });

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
        setStep({
          kind: "uploading",
          folder,
          done,
          total: prepared.files.length,
        });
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
    setStep({ kind: "publishing", folder });
    const published = await publishSkillUploadAction({
      uploadId: prepared.uploadId,
      folderName: folder.folderName,
      files: entries,
    });
    if (!published.ok) {
      return setStep({ kind: "failed", problems: published.problems });
    }
    setStep({ kind: "done", folder, result: published.result });
    queryClient.invalidateQueries({ queryKey: ["skills"] });
  }

  return (
    // Persistent once a folder is open, and while anything runs: a click on
    // the backdrop or Escape doesn't throw the workspace away. The close
    // button still does.
    <Modal
      open={open}
      onClose={step.kind === "start" || step.kind === "done" ||
          step.kind === "failed"
        ? close
        : () => {}}
      size="full"
    >
      <div
        {...dropTarget}
        className="flex h-full w-full flex-col overflow-hidden border border-line bg-bg"
      >
        {step.kind === "start" || step.kind === "reading"
          ? (
            <Start
              setup={setup}
              over={over}
              reading={step.kind === "reading"}
              message={step.kind === "start" ? step.message : null}
              onChoose={() => read(pickDirectory)}
              onInput={(list) => read(async () => folderFromInput(list))}
              onClose={close}
            />
          )
          : step.kind === "workspace"
          ? (
            <Workspace
              folder={step.folder}
              inspection={step.inspection}
              onBack={reset}
              onClose={close}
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
          )
          : <Outcome step={step} onAgain={reset} onClose={close} />}
      </div>
    </Modal>
  );
}

// START --------------------------------------------------------------------------

function Start({ setup, over, reading, message, onChoose, onInput, onClose }: {
  setup: SetupState;
  over: boolean;
  reading: boolean;
  message: string | null;
  onChoose: () => void;
  onInput: (list: FileList) => void;
  onClose: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);

  // React doesn't know webkitdirectory, so it's set on the element itself.
  useEffect(() => {
    input.current?.setAttribute("webkitdirectory", "");
  }, []);

  return (
    // The close button sits outside the scrolling area, so it stays in the
    // corner however far the content scrolls.
    <div className="relative flex min-h-0 flex-1">
      {!reading && (
        <CloseButton
          onClose={onClose}
          className="absolute right-4 top-4 z-10 bg-bg"
        />
      )}
      <div className="flex flex-1 overflow-y-auto px-8 py-16">
        {
          /* Centred with auto margins, not flex centring: content taller than
          the dialog then starts at the top and scrolls, instead of spilling
          above it out of reach. */
        }
        <div className="m-auto flex w-full max-w-2xl flex-col gap-10">
          <div className="flex flex-col gap-2">
            <h2 className="text-2xl font-medium">Add a skill</h2>
            <p className="text-sm text-fg/70">
              Upload the skill&apos;s folder, the one with SKILL.md in it, or a
              folder holding several. You&apos;ll see every file before anything
              is published.
            </p>
          </div>

          <div className="flex flex-col gap-3">
            <div
              className={`flex flex-col items-center justify-center gap-5 px-8 py-24 text-center transition-colors duration-[80ms] ${
                over ? "bg-brand/10" : "bg-fg/3"
              }`}
            >
              {reading
                ? (
                  <>
                    <Loader className="size-7 text-brand" />
                    <p className="text-sm" role="status">Reading the folder…</p>
                  </>
                )
                : (
                  <>
                    <FolderUp
                      className={`size-9 ${over ? "text-brand" : "text-fg/35"}`}
                      aria-hidden
                    />
                    <div className="flex flex-col gap-1">
                      <p className="text-base font-medium">
                        {over
                          ? "Let go to read it"
                          : "Drop a skill folder here"}
                      </p>
                      <p className="text-sm text-fg/60">
                        Up to 1 MB a file and 5 MB a skill.
                      </p>
                    </div>
                    <Button
                      variant="secondary"
                      onClick={() => (canPickDirectory()
                        ? onChoose()
                        : input.current?.click())}
                    >
                      Choose a folder
                    </Button>
                  </>
                )}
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

          {!reading && <GitHubOption setup={setup} />}
        </div>
      </div>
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

// WORKSPACE ----------------------------------------------------------------------

function Workspace({ folder, inspection, onBack, onClose, onPublish }: {
  folder: PickedFolder;
  inspection: Inspection;
  onBack: () => void;
  onClose: () => void;
  onPublish: () => void;
}) {
  const [selected, setSelected] = useState<TreeNode>(() =>
    firstSkillMd(inspection.root) ?? inspection.root
  );
  const bytes = folder.files.reduce((sum, f) => sum + f.file.size, 0);
  const skills = inspection.skills.size;
  const failing = skills - inspection.publishable;
  const blocked = inspection.publishable === 0 ||
    inspection.problems.length > 0;

  return (
    <>
      {
        /* One slim line: the folder, a Read only tag, its breakdown, then
          close. Nothing in the workspace can be edited: changes are made in
          the folder, then uploaded again. */
      }
      <header className="flex items-center gap-3 px-5 py-2.5">
        <h2 className="shrink-0 truncate text-sm font-medium">
          {folder.folderName}
        </h2>
        <span className="shrink-0 bg-fg/8 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-fg/60">
          Read only
        </span>
        <span aria-hidden className="h-3.5 w-px shrink-0 bg-fg/15" />
        <p className="min-w-0 flex-1 truncate text-xs text-fg/60">
          {skills === 0
            ? "No SKILL.md found. Varis publishes each folder that holds one."
            : `${inspection.publishable} of ${skills} ${
              skills === 1 ? "skill" : "skills"
            } ready`}
          {failing > 0 && skills > 0 && `, ${failing} won't publish`}
          {` · ${folder.files.length} ${
            folder.files.length === 1 ? "file" : "files"
          }, ${formatSize(bytes)}`}
        </p>
        <CloseButton onClose={onClose} className="-mr-2 shrink-0" />
      </header>

      {(inspection.problems.length > 0 || inspection.warnings.length > 0) && (
        <div className="flex flex-col gap-1 px-5 pb-2">
          {inspection.problems.map((p) => (
            <Note key={p} text={p} tone="danger" />
          ))}
          {inspection.warnings.map((w) => (
            <Note key={w} text={w} tone="warning" />
          ))}
        </div>
      )}

      {
        /* The tree on the page's own background; the open file on a slightly
          darker surface, so the two read apart without a line. */
      }
      <div className="flex min-h-0 flex-1">
        <aside className="w-72 shrink-0 overflow-y-auto">
          <FileTree
            inspection={inspection}
            selected={selected.path}
            onSelect={setSelected}
          />
        </aside>
        <main className="editor-surface min-w-0 flex-1 mr-5">
          <FileViewer node={selected} inspection={inspection} />
        </main>
      </div>

      <footer className="flex items-center justify-end gap-2 px-5 py-3">
        <Button variant="ghost" onClick={onBack}>Choose another</Button>
        <Button disabled={blocked} onClick={onPublish}>
          {failing > 0 && inspection.publishable > 0
            ? `Publish ${inspection.publishable} ready`
            : "Publish"}
        </Button>
      </footer>
    </>
  );
}

/** The first SKILL.md, opened when the workspace appears. */
function firstSkillMd(node: TreeNode): TreeNode | null {
  if (node.kind === "file") return node.name === "SKILL.md" ? node : null;
  const direct = node.children.find((c) =>
    c.kind === "file" && c.name === "SKILL.md"
  );
  if (direct) return direct;
  for (const child of node.children) {
    const found = firstSkillMd(child);
    if (found) return found;
  }
  return null;
}

// SENDING AND RESULTS ------------------------------------------------------------

function Outcome({ step, onAgain, onClose }: {
  step: Extract<Step, { kind: "uploading" | "publishing" | "done" | "failed" }>;
  onAgain: () => void;
  onClose: () => void;
}) {
  return (
    // As on the start screen: the close button stays put while the results
    // scroll.
    <div className="relative flex min-h-0 flex-1">
      {(step.kind === "done" || step.kind === "failed") && (
        <CloseButton
          onClose={onClose}
          className="absolute right-4 top-4 z-10 bg-bg"
        />
      )}
      <div className="flex flex-1 overflow-y-auto px-8 py-16">
        {
          /* Auto margins, as on the start screen, so a long list starts at the
          top. */
        }
        <div className="m-auto flex w-full max-w-xl flex-col gap-8">
          {step.kind === "uploading" && (
            <Sending done={step.done} total={step.total} />
          )}
          {step.kind === "publishing" && (
            <div
              className="flex flex-col items-center gap-3 text-center"
              role="status"
            >
              <Loader className="size-7 text-brand" />
              <p className="text-sm">Publishing {step.folder.folderName}…</p>
              <p className="text-xs text-fg/60">
                Checking each skill and storing its version.
              </p>
            </div>
          )}
          {step.kind === "done" && (
            <Result result={step.result} onAgain={onAgain} onClose={onClose} />
          )}
          {step.kind === "failed" && (
            <>
              <h2 className="text-xl font-medium">Not published</h2>
              <div className="flex flex-col gap-2">
                {step.problems.map((p) => (
                  <Note key={p} text={p} tone="danger" />
                ))}
              </div>
              <div className="flex justify-end">
                <Button variant="secondary" onClick={onAgain}>Try again</Button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function Sending({ done, total }: { done: number; total: number }) {
  const percent = total === 0 ? 0 : Math.round((done / total) * 100);
  return (
    <div className="flex flex-col gap-3" role="status">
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

function Result(
  { result, onAgain, onClose }: {
    result: UploadResult;
    onAgain: () => void;
    onClose: () => void;
  },
) {
  return (
    <>
      <div className="flex flex-col gap-2">
        <h2 className="text-xl font-medium">
          {result.conclusion === "failure"
            ? "Not everything published"
            : "Published"}
        </h2>
        <p
          className={`text-sm ${
            result.conclusion === "failure" ? "text-danger" : "text-fg/70"
          }`}
        >
          {result.title}
        </p>
      </div>
      {
        /* Two lines a skill: its name, with a caution to hover when there's
          something worth knowing, then what happened to it. */
      }
      <ul className="flex flex-col gap-7">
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
            <div className="flex min-w-0 flex-col gap-1.5">
              <p className="flex items-center gap-2 text-sm font-medium">
                {skill.name}
                {skill.notices.length > 0 && (
                  <StatusIcon
                    tone="caution"
                    message={skill.notices.map((n) => n.replaceAll("`", ""))
                      .join(" ")}
                  />
                )}
              </p>
              <p className="text-xs leading-relaxed text-fg/70">
                {skill.text.replaceAll("`", "")}
              </p>
            </div>
          </li>
        ))}
      </ul>
      {result.warnings.map((w) => <Note key={w} text={w} tone="warning" />)}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onAgain}>Upload another</Button>
        <Button onClick={onClose}>Done</Button>
      </div>
    </>
  );
}

// SMALL PIECES -------------------------------------------------------------------

function Note({ text, tone }: { text: string; tone: "danger" | "warning" }) {
  return (
    <p
      className={`flex gap-2 text-sm ${
        tone === "danger" ? "text-danger" : "text-warning"
      }`}
    >
      <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
      <span>{text.replaceAll("`", "")}</span>
    </p>
  );
}

function CloseButton(
  { onClose, className = "" }: { onClose: () => void; className?: string },
) {
  return (
    <button
      type="button"
      onClick={onClose}
      aria-label="Close"
      className={`p-2 text-fg/50 hover:text-fg hover:bg-fg/5 cursor-pointer ${className}`}
    >
      <X className="size-4" />
    </button>
  );
}
