"use client";

import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, FolderUp, XCircle } from "lucide-react";
import { type DragEvent, useEffect, useRef, useState } from "react";
import { Button } from "@/app/_shared/components/button";
import { Modal } from "@/app/_shared/components/modal";
import {
  folderFromDrop,
  folderFromInput,
  type PickedFolder,
} from "@/lib/skills/pick-folder";
import type { UploadResult } from "@/lib/skills/upload";
import { uploadProblems } from "@/lib/skills/upload-files";
import { browserClient } from "@/lib/supabase/client";
import { prepareSkillUploadAction, publishSkillUploadAction } from "../actions";

// Publishing from the dashboard (U1): pick or drop a folder, check it, send
// its files straight to Storage, then publish them through the pipeline a
// push runs. The result reads as a GitHub check run would.
//
//   pick        choose a folder, or drop one
//   review      what's in it, and anything that stops it, checked here first
//   uploading   each file to its signed URL, a few at a time
//   publishing  the server reads them back and publishes
//   done        what happened to each skill
//
// A folder may be one skill (SKILL.md at its top, named after the folder)
// or hold several, each in its own folder, as a repository can.

type Step =
  | { kind: "pick"; message: string | null }
  | { kind: "review"; folder: PickedFolder }
  | { kind: "uploading"; done: number; total: number }
  | { kind: "publishing" }
  | { kind: "done"; result: UploadResult }
  | { kind: "failed"; problems: string[] };

/** Files sent to Storage at once. */
const UPLOAD_CONCURRENCY = 4;

export function UploadSkill() {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<Step>({ kind: "pick", message: null });
  const queryClient = useQueryClient();
  const busy = step.kind === "uploading" || step.kind === "publishing";

  function close() {
    if (busy) return;
    setOpen(false);
    setStep({ kind: "pick", message: null });
  }

  async function publish(folder: PickedFolder) {
    const entries = folder.files.map((f) => ({
      path: f.path,
      size: f.file.size,
    }));

    // 1. Signed upload URLs, one per file.
    const prepared = await prepareSkillUploadAction(entries);
    if (!prepared.ok) {
      return setStep({ kind: "failed", problems: prepared.problems });
    }

    // 2. Each file straight to Storage, never through Varis.
    const bucket = browserClient().storage.from("skills");
    const byPath = new Map(folder.files.map((f) => [f.path, f.file]));
    let done = 0;
    setStep({ kind: "uploading", done, total: prepared.files.length });
    for (let i = 0; i < prepared.files.length; i += UPLOAD_CONCURRENCY) {
      const batch = prepared.files.slice(i, i + UPLOAD_CONCURRENCY);
      const errors = await Promise.all(batch.map(async (f) => {
        const { error } = await bucket.uploadToSignedUrl(
          f.key,
          f.token,
          byPath.get(f.path)!,
        );
        done += 1;
        setStep({ kind: "uploading", done, total: prepared.files.length });
        return error ? f.path : null;
      }));
      const failed = errors.find((e) => e !== null);
      if (failed) {
        return setStep({
          kind: "failed",
          problems: [
            `\`${failed}\` didn't upload. Check your connection and try again.`,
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
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        Upload a folder
      </Button>
      <Modal open={open} onClose={close} size="md">
        <div className="bg-bg p-8 flex flex-col gap-8">
          <div className="flex flex-col gap-2">
            <h2 className="text-lg font-medium">Upload a skill</h2>
            <p className="text-sm text-fg/70">
              Pick the skill&apos;s folder, the one with SKILL.md in it, or a
              folder holding several skills. Uploading it again later publishes
              a new version.
            </p>
          </div>

          {step.kind === "pick" && (
            <PickFolder
              message={step.message}
              onPicked={(folder) => setStep({ kind: "review", folder })}
              onRefused={(message) => setStep({ kind: "pick", message })}
            />
          )}
          {step.kind === "review" && (
            <Review
              folder={step.folder}
              onBack={() => setStep({ kind: "pick", message: null })}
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
            <p className="text-sm">
              Uploading {step.done} of {step.total} files…
            </p>
          )}
          {step.kind === "publishing" && <p className="text-sm">Publishing…</p>}
          {step.kind === "done" && (
            <Result
              result={step.result}
              onAgain={() => setStep({ kind: "pick", message: null })}
              onClose={close}
            />
          )}
          {step.kind === "failed" && (
            <div className="flex flex-col gap-6">
              <Problems problems={step.problems} />
              <Button
                variant="secondary"
                className="self-start"
                onClick={() => setStep({ kind: "pick", message: null })}
              >
                Start again
              </Button>
            </div>
          )}
        </div>
      </Modal>
    </>
  );
}

function PickFolder({ message, onPicked, onRefused }: {
  message: string | null;
  onPicked: (folder: PickedFolder) => void;
  onRefused: (message: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);

  // React doesn't know webkitdirectory, so it's set on the element itself.
  useEffect(() => {
    input.current?.setAttribute("webkitdirectory", "");
  }, []);

  async function drop(event: DragEvent) {
    event.preventDefault();
    setOver(false);
    const picked = await folderFromDrop(event.dataTransfer.items);
    if (typeof picked === "string") onRefused(picked);
    else onPicked(picked);
  }

  return (
    <div className="flex flex-col gap-3">
      <div
        onDragOver={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={drop}
        className={`flex flex-col items-center gap-4 px-6 py-12 transition-colors ${
          over ? "bg-brand/10" : "bg-fg/4"
        }`}
      >
        <FolderUp className="size-6 text-fg/60" aria-hidden />
        <p className="text-sm text-fg/70">Drop a folder here, or</p>
        <Button variant="secondary" onClick={() => input.current?.click()}>
          Choose a folder
        </Button>
        <input
          ref={input}
          type="file"
          multiple
          className="hidden"
          onChange={(event) => {
            const picked = event.target.files &&
              folderFromInput(event.target.files);
            event.target.value = "";
            if (picked) onPicked(picked);
          }}
        />
      </div>
      {message && <p className="text-xs text-danger">{message}</p>}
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
  const skillFiles =
    entries.filter((f) => f.path === "SKILL.md" || f.path.endsWith("/SKILL.md"))
      .length;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <p className="text-sm font-medium">{folder.folderName}</p>
        <p className="text-xs text-fg/70">
          {entries.length} {entries.length === 1 ? "file" : "files"},{" "}
          {(bytes / 1_048_576).toFixed(1)} MB. {skillFiles === 0
            ? "No SKILL.md found, so nothing would publish."
            : `${skillFiles} SKILL.md ${
              skillFiles === 1 ? "file" : "files"
            } found.`}
        </p>
      </div>
      {problems.length > 0 && <Problems problems={problems} />}
      <div className="flex gap-3 justify-end">
        <Button variant="ghost" onClick={onBack}>Choose another</Button>
        <Button
          disabled={problems.length > 0 || skillFiles === 0}
          onClick={onPublish}
        >
          Publish
        </Button>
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
    <div className="flex flex-col gap-6">
      <p
        className={`text-sm font-medium ${
          result.conclusion === "failure" ? "text-danger" : ""
        }`}
      >
        {result.title}
      </p>
      <div className="flex flex-col gap-5">
        {result.skills.map((skill) => (
          <div key={skill.folder || skill.name} className="flex gap-3">
            {skill.problem
              ? (
                <XCircle
                  className="size-4 shrink-0 mt-0.5 text-danger"
                  aria-label="Not published"
                />
              )
              : (
                <CheckCircle2
                  className="size-4 shrink-0 mt-0.5 text-success"
                  aria-label="Done"
                />
              )}
            <div className="flex flex-col gap-1 min-w-0">
              <p className="text-sm font-medium">{skill.name}</p>
              <p className="text-sm text-fg/80">{skill.text}</p>
              {skill.notices.map((notice) => (
                <p key={notice} className="text-xs text-fg/60">{notice}</p>
              ))}
            </div>
          </div>
        ))}
      </div>
      {result.warnings.length > 0 && (
        <div className="flex flex-col gap-1">
          {result.warnings.map((w) => (
            <p key={w} className="text-xs text-warning">{w}</p>
          ))}
        </div>
      )}
      <div className="flex gap-3 justify-end">
        <Button variant="ghost" onClick={onAgain}>Upload another</Button>
        <Button onClick={onClose}>Done</Button>
      </div>
    </div>
  );
}

function Problems({ problems }: { problems: string[] }) {
  return (
    <ul className="flex flex-col gap-1">
      {problems.slice(0, 8).map((p) => (
        <li key={p} className="text-xs text-danger">{p}</li>
      ))}
      {problems.length > 8 && (
        <li className="text-xs text-danger">And {problems.length - 8} more.</li>
      )}
    </ul>
  );
}
