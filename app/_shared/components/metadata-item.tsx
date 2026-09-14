"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";

const COPIED_TIMEOUT_MS = 1500;

/** Click-to-copy text with a small "Copied" bubble that fades in above it. */
export function CopyableText({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, []);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      return;
    }

    setCopied(true);
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    timeoutRef.current = setTimeout(() => setCopied(false), COPIED_TIMEOUT_MS);
  }

  return (
    // The tooltip is an absolutely-positioned sibling of the truncating
    // button, not a child of it — nesting it inside would clip it, since the
    // button needs overflow-hidden for its own text ellipsis.
    <span className="relative block max-w-full">
      <span
        aria-hidden={!copied}
        className={`pointer-events-none absolute bottom-full left-0 mb-1 whitespace-nowrap rounded-md bg-fg px-1.5 py-0.5 text-[11px] font-medium text-bg transition-all duration-200 ${
          copied ? "translate-y-0 opacity-100" : "translate-y-0.5 opacity-0"
        }`}
      >
        Copied
      </span>
      <button
        type="button"
        onClick={handleCopy}
        className="block max-w-full cursor-pointer truncate text-left hover:text-fg/90"
      >
        {value}
      </button>
    </span>
  );
}

export function MetadataItem({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    // No overflow-hidden here: CopyableText's "Copied" bubble is absolutely
    // positioned and needs to escape this box, not be clipped by it. Plain
    // text values wrap instead of ellipsis-truncating, which is fine at this
    // width.
    <div className="flex flex-col gap-1 min-w-0">
      <p className="text-xs text-fg/60">{label}</p>
      <div className="text-sm text-fg">{children}</div>
    </div>
  );
}
