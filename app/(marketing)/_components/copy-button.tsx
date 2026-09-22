"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";

/** Copies a code sample and confirms it in place for a beat. */
export function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard access can be denied; the sample is selectable either way.
    }
  }

  return (
    <button
      type="button"
      onClick={handleCopy}
      aria-label={copied ? "Copied" : "Copy code"}
      className="cursor-pointer text-fg/40 transition-colors hover:text-fg/70"
    >
      {copied
        ? <Check size={13} className="text-accent" />
        : <Copy size={13} />}
    </button>
  );
}
