"use client";

import { CircleCheck, Folder, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { CodeEditor } from "@/app/_shared/components/code-editor";
import { Loader } from "@/app/_shared/components/loader";
import type { Inspection, TreeNode } from "@/lib/skills/upload/inspect-folder";

// The main area of the upload's editor view: the file or folder picked in
// the tree. A text file opens read-only in the code editor; an image shows
// as itself; anything else says what it is. A folder says whether it's a
// skill, and what stops it publishing, if anything.

export function FileViewer(
  { node, inspection }: { node: TreeNode; inspection: Inspection },
) {
  const flags = inspection.flags.get(node.path) ?? [];
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between gap-4 px-6 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <p className="truncate font-mono text-xs text-fg/60">
            {node.path === ""
              ? `${node.name}/`
              : node.kind === "folder"
              ? `${node.path}/`
              : node.path}
          </p>
        </div>
        {node.kind === "file" && (
          <p className="shrink-0 text-xs text-fg/50 tabular-nums">
            {formatSize(node.size)}
          </p>
        )}
      </div>
      {flags.length > 0 && <Flags flags={flags} />}
      <div className="min-h-0 flex-1 overflow-auto">
        {node.kind === "file"
          ? <FileContent node={node} />
          : <FolderSummary node={node} inspection={inspection} />}
      </div>
    </div>
  );
}

function Flags({ flags }: { flags: string[] }) {
  return (
    <ul className="mx-6 mb-3 flex flex-col gap-1 bg-danger/8 px-4 py-3">
      {flags.map((flag) => (
        <li key={flag} className="flex gap-2 text-sm text-danger">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
          <span>{flag.replaceAll("`", "")}</span>
        </li>
      ))}
    </ul>
  );
}

const IMAGE = /\.(png|jpe?g|gif|webp|svg|avif)$/i;

type Content =
  | { kind: "text"; text: string }
  | { kind: "image"; url: string }
  | { kind: "binary" };

function FileContent({ node }: { node: TreeNode & { kind: "file" } }) {
  const [content, setContent] = useState<Content | null>(null);

  useEffect(() => {
    let url: string | null = null;
    let current = true;
    (async () => {
      if (IMAGE.test(node.name)) {
        url = URL.createObjectURL(node.file);
        if (current) setContent({ kind: "image", url });
        return;
      }
      const text = await readText(node.file);
      if (current) {
        setContent(text === null ? { kind: "binary" } : { kind: "text", text });
      }
    })();
    return () => {
      current = false;
      setContent(null);
      if (url) URL.revokeObjectURL(url);
    };
  }, [node]);

  if (!content) {
    return (
      <div className="flex justify-center py-16">
        <Loader className="size-5 text-fg/40" />
      </div>
    );
  }
  if (content.kind === "image") {
    return (
      <div className="flex justify-center p-6">
        {/* eslint-disable-next-line @next/next/no-img-element -- a local file, never optimised */}
        <img
          src={content.url}
          alt={node.name}
          className="max-h-[60vh] max-w-full object-contain"
        />
      </div>
    );
  }
  if (content.kind === "binary") {
    return (
      <p className="px-6 text-sm text-fg/60">
        A binary file. It&apos;s published as it is.
      </p>
    );
  }
  return (
    <CodeEditor
      value={content.text}
      onChange={() => {}}
      readOnly
      filename={node.name}
      height="100%"
      className="h-full px-2"
    />
  );
}

function FolderSummary(
  { node, inspection }: {
    node: TreeNode & { kind: "folder" };
    inspection: Inspection;
  },
) {
  const skill = inspection.skills.get(node.path);
  const files = countFiles(node);

  return (
    <div className="flex flex-col gap-6 px-6 py-4">
      <div className="flex items-center gap-3">
        <span
          className={`flex size-10 items-center justify-center ${
            !skill
              ? "bg-fg/5 text-fg/60"
              : skill.problems.length
              ? "bg-danger/10 text-danger"
              : "bg-success/12 text-success"
          }`}
        >
          {!skill
            ? <Folder className="size-5" />
            : skill.problems.length
            ? <TriangleAlert className="size-5" />
            : <CircleCheck className="size-5" />}
        </span>
        <div className="flex flex-col gap-0.5">
          <p className="text-sm font-medium">
            {!skill
              ? node.name
              : skill.problems.length
              ? `${skill.name} won't publish`
              : `${skill.name} is ready`}
          </p>
          <p className="text-xs text-fg/60">
            {skill ? "A skill: this folder holds a SKILL.md." : "A folder."}
            {" "}
            {files.count} {files.count === 1 ? "file" : "files"},{" "}
            {formatSize(files.bytes)}.
          </p>
        </div>
      </div>
      {skill && skill.problems.length === 0 && (
        <p className="max-w-prose text-sm text-fg/70">
          Agents will install it as handle/{skill.name}. Open its SKILL.md on
          the left to read it before you publish.
        </p>
      )}
    </div>
  );
}

function countFiles(node: TreeNode): { count: number; bytes: number } {
  if (node.kind === "file") return { count: 1, bytes: node.size };
  return node.children.map(countFiles).reduce(
    (sum, c) => ({ count: sum.count + c.count, bytes: sum.bytes + c.bytes }),
    { count: 0, bytes: 0 },
  );
}

/** The file as UTF-8 text, or null when it isn't text. */
async function readText(file: File): Promise<string | null> {
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(
      await file.arrayBuffer(),
    );
    return text.includes("\0") ? null : text;
  } catch {
    return null;
  }
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return bytes < 1_048_576
    ? `${Math.round(bytes / 1024)} KB`
    : `${(bytes / 1_048_576).toFixed(1)} MB`;
}
