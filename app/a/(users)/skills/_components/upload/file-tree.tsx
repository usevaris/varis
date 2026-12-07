"use client";

import {
  ChevronRight,
  CircleCheck,
  File,
  FileCode,
  FileText,
  Folder,
  FolderOpen,
  TriangleAlert,
} from "lucide-react";
import { useState } from "react";
import { FloatingTooltip } from "@/app/_shared/components/tooltip";
import type { Inspection, TreeNode } from "@/lib/skills/upload/inspect-folder";

// The uploaded folder as an editor's file tree. A skill folder (one holding
// a SKILL.md) that would publish gets a green check; a folder or file that
// breaks a rule, such as a skill nested in another, gets a warning. Folders
// open and close; clicking any row opens it on the right.

export function FileTree({ inspection, selected, onSelect }: {
  inspection: Inspection;
  selected: string;
  onSelect: (node: TreeNode) => void;
}) {
  // Every folder starts open, so the creator sees the whole structure.
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const toggle = (path: string) =>
    setClosed((current) => {
      const next = new Set(current);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });

  return (
    <ul role="tree" aria-label="Uploaded files" className="flex flex-col py-2">
      <Row
        node={inspection.root}
        depth={0}
        {...{ inspection, selected, onSelect, closed, toggle }}
      />
    </ul>
  );
}

function Row({ node, depth, inspection, selected, onSelect, closed, toggle }: {
  node: TreeNode;
  depth: number;
  inspection: Inspection;
  selected: string;
  onSelect: (node: TreeNode) => void;
  closed: Set<string>;
  toggle: (path: string) => void;
}) {
  const isFolder = node.kind === "folder";
  const open = isFolder && !closed.has(node.path);
  const skill = isFolder ? inspection.skills.get(node.path) : undefined;
  const flagged = (inspection.flags.get(node.path)?.length ?? 0) > 0;
  const active = selected === node.path &&
    (isFolder ? selected === node.path : true);

  return (
    <li
      role="treeitem"
      aria-expanded={isFolder ? open : undefined}
      aria-selected={active}
    >
      <button
        type="button"
        onClick={() => {
          if (isFolder && node.path !== "" && selected === node.path) {
            toggle(
              node.path,
            );
          }
          onSelect(node);
        }}
        style={{ paddingLeft: `${depth * 14 + 10}px` }}
        className={`group flex w-full items-center gap-1.5 py-1.5 pr-3 text-left text-[13px] cursor-pointer transition-colors duration-[80ms] ${
          active ? "bg-fg/8 text-fg" : "text-fg/80 hover:bg-fg/4"
        }`}
      >
        {isFolder
          ? (
            <ChevronRight
              onClick={(event) => {
                event.stopPropagation();
                toggle(node.path);
              }}
              className={`size-3.5 shrink-0 text-fg/40 transition-transform duration-[80ms] ${
                open ? "rotate-90" : ""
              }`}
            />
          )
          : <span className="size-3.5 shrink-0" />}
        <NodeIcon node={node} open={open} />
        <span className="min-w-0 flex-1 truncate">{node.name}</span>
        {flagged
          ? (
            <StatusIcon
              tone="danger"
              message={inspection.flags.get(node.path)!.join(" ").replaceAll(
                "`",
                "",
              )}
            />
          )
          : skill && (
            <StatusIcon
              tone="success"
              message={`A skill: this folder holds a SKILL.md with nothing stopping it, so ${skill.name} will publish.`}
            />
          )}
      </button>
      {isFolder && open && node.children.length > 0 && (
        <ul role="group">
          {node.children.map((child) => (
            <Row
              key={child.path}
              node={child}
              depth={depth + 1}
              {...{ inspection, selected, onSelect, closed, toggle }}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

const CODE =
  /\.(ts|tsx|js|jsx|mjs|cjs|py|rb|go|rs|sh|bash|zsh|ps1|json|ya?ml|toml|sql)$/i;
const TEXT = /\.(md|markdown|txt|csv|html?|css|xml)$/i;

function NodeIcon({ node, open }: { node: TreeNode; open: boolean }) {
  const className = "size-4 shrink-0 text-fg/50";
  if (node.kind === "folder") {
    return open
      ? <FolderOpen className={className} />
      : <Folder className={className} />;
  }
  if (CODE.test(node.name)) return <FileCode className={className} />;
  if (TEXT.test(node.name) || node.name === "LICENSE") {
    return <FileText className={className} />;
  }
  return <File className={className} />;
}

/**
 * A small status icon that explains itself on hover: a check for a skill
 * that will publish, a warning for a rule broken, a caution for something
 * worth knowing that stops nothing. Shared with the upload's results.
 */
export function StatusIcon(
  { tone, message }: {
    tone: "success" | "danger" | "caution";
    message: string;
  },
) {
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const Icon = tone === "success" ? CircleCheck : TriangleAlert;
  const colour = tone === "success"
    ? "text-success"
    : tone === "danger"
    ? "text-danger"
    : "text-warning";
  return (
    <span
      onMouseEnter={(event) =>
        setAnchor(event.currentTarget.getBoundingClientRect())}
      onMouseLeave={() => setAnchor(null)}
      aria-label={message}
      className="flex shrink-0"
    >
      <Icon className={`size-3.5 ${colour}`} />
      {anchor && <FloatingTooltip label={message} anchor={anchor} wrap />}
    </span>
  );
}
