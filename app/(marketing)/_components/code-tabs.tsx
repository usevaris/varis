"use client";

import { useState, useSyncExternalStore } from "react";
import { SegmentedControl } from "@/app/_shared/components/segmented-control";
import { Code } from "./code";
import { CopyButton } from "./copy-button";

// A code sample in its own card, with tabs such as one install command per
// OS. The tabs are the dashboard's segmented control, so they read as things
// to press. The code sits in a shaded well inside the card, with the copy
// button in its corner.

export type CodeTab = { id: string; label: string; code: string };

export type DesktopOs = "macos" | "linux" | "windows";

export function CodeTabs({
  title,
  tabs,
  detectOs = false,
}: {
  title: string;
  tabs: CodeTab[];
  /**
   * Opens on the visitor's own OS when a tab's id is "macos", "linux", or
   * "windows". The server renders the first tab; the switch happens after
   * hydration, so the two never disagree.
   */
  detectOs?: boolean;
}) {
  // The visitor's pick, once they make one. Until then, their OS.
  const [picked, setPicked] = useState<string | null>(null);
  const os = useSyncExternalStore(
    noSubscription,
    () => (detectOs ? visitorOs() : null),
    // The server can't know, so it renders the first tab; React swaps in the
    // visitor's OS right after hydration without a mismatch.
    () => null,
  );

  const active = tabs.find((tab) => tab.id === picked) ??
    tabs.find((tab) => tab.id === os) ??
    tabs[0];

  return (
    <div className="min-w-0 border border-line/50 bg-bg p-2 shadow-[0_1px_2px_rgb(0_0_0/0.04)]">
      <div className="flex flex-wrap items-center justify-between gap-3 px-1 pb-2">
        <span className="font-mono text-[11px] tracking-[0.14em] text-fg/50 uppercase">
          {title}
        </span>
        <span className="flex items-center gap-2">
          {tabs.length > 1
            ? (
              <SegmentedControl
                options={tabs.map((tab) => ({
                  value: tab.id,
                  label: tab.label,
                }))}
                value={active.id}
                onChange={setPicked}
              />
            )
            : (
              <span className="rounded-full bg-fg/8 px-3 py-1 text-[11px] font-medium text-fg">
                {active.label}
              </span>
            )}
        </span>
      </div>
      {
        /* The copy button sits in the code's top-right corner, where every
          install snippet keeps it, centred on the first line; the code
          leaves room for it. */
      }
      <div className="relative bg-fg/[0.035]">
        <Code code={active.code} className="mr-10" />
        <span className="absolute top-2 right-2">
          <CopyButton text={withoutPrompts(active.code)} />
        </span>
      </div>
    </div>
  );
}

/** The OS doesn't change while the page is open. */
export function noSubscription() {
  return () => {};
}

/** What gets copied: the commands, never the "$ " prompt in front of them. */
export function withoutPrompts(code: string): string {
  return code
    .split("\n")
    .map((line) => (line.startsWith("$ ") ? line.slice(2) : line))
    .join("\n");
}

/**
 * The visitor's desktop OS, or null when it can't run the CLI (a phone) or
 * can't be told. Prefers User-Agent Client Hints, where the browser has them.
 */
export function visitorOs(): DesktopOs | null {
  const nav = navigator as Navigator & {
    userAgentData?: { platform?: string };
  };
  const platform = (nav.userAgentData?.platform ?? "").toLowerCase();
  const agent = navigator.userAgent.toLowerCase();

  if (/android|iphone|ipad|ipod/.test(agent)) return null;
  if (platform.includes("win") || agent.includes("windows")) return "windows";
  if (platform.includes("mac") || agent.includes("mac os")) return "macos";
  if (platform.includes("linux") || agent.includes("linux")) return "linux";
  return null;
}
