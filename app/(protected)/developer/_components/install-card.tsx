"use client";

import { useState, useSyncExternalStore } from "react";
import { Check, Copy } from "lucide-react";
import { SegmentedControl } from "@/app/_shared/components/segmented-control";
import { type DesktopOs, neverChanges, visitorOs } from "@/lib/visitor-os";
import { DocLink } from "./doc-link";

export type Install = {
  /** "macos", "linux", or "windows" opens on the visitor's own OS. */
  id: string;
  label: string;
  /** One command per line, without the "$ " prompt. */
  commands: string[];
};

/**
 * A tool and how to install it, across the page: what it is and a link to
 * its docs on the left, the install command on the right. With more than one
 * way to install, a segmented control picks between them, starting on the
 * visitor's OS.
 */
export function InstallCard({
  name,
  badge,
  description,
  docHref,
  installs,
}: {
  name: string;
  /** A small mark beside the name, such as "TS". */
  badge?: string;
  description: string;
  docHref: string;
  installs: Install[];
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const os = useSyncExternalStore<DesktopOs | null>(neverChanges, visitorOs, () => null);
  const install = installs.find((i) => i.id === picked) ??
    installs.find((i) => i.id === os) ??
    installs[0];

  return (
    <div className="grid gap-5 rounded-2xl border border-fg/8 p-5 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] md:items-center md:gap-8">
      <div className="flex flex-col gap-2">
        <p className="flex items-center gap-2 text-sm font-semibold">
          {badge && (
            <span className="flex h-5 min-w-5 items-center justify-center rounded bg-blue-600 px-1 text-[10px] font-bold text-white">
              {badge}
            </span>
          )}
          {name}
        </p>
        <p className="text-sm text-fg/60">{description}</p>
        <DocLink href={docHref} className="mt-1">Read the doc</DocLink>
      </div>

      <div className="flex min-w-0 flex-col gap-2">
        {installs.length > 1 && (
          <SegmentedControl
            className="self-start"
            options={installs.map((i) => ({ value: i.id, label: i.label }))}
            value={install.id}
            onChange={setPicked}
          />
        )}
        <CommandBlock commands={install.commands} />
      </div>
    </div>
  );
}

function CommandBlock({ commands }: { commands: string[] }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(commands.join("\n"));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard access can be denied; the command is selectable either way.
    }
  }

  return (
    <div className="flex items-start gap-2 rounded-xl bg-fg/5 py-2.5 pr-2 pl-4">
      <pre className="min-w-0 flex-1 overflow-x-auto py-0.5 font-mono text-[13px] leading-relaxed">
        {commands.map((command) => (
          <div key={command} className="whitespace-pre">
            <span className="text-fg/35 select-none">$ </span>
            {command}
          </div>
        ))}
      </pre>
      <button
        type="button"
        onClick={copy}
        aria-label={copied ? "Copied" : "Copy command"}
        className="shrink-0 cursor-pointer rounded-md p-1.5 text-fg/50 hover:bg-fg/10 hover:text-fg"
      >
        {copied ? <Check className="size-4 text-green-600" /> : <Copy className="size-4" />}
      </button>
    </div>
  );
}
