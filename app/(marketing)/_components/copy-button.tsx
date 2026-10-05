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
      className="inline-flex size-7 cursor-pointer items-center justify-center rounded-md text-fg/45 transition-[color,background-color,transform] duration-100 hover:bg-fg/8 hover:text-fg active:scale-[0.92]"
    >
      {copied
        ? <Check size={14} className="text-accent" />
        : <Copy size={14} />}
    </button>
  );
}
