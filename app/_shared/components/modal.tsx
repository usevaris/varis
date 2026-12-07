"use client";

import { type ReactNode, useEffect, useState } from "react";
import { createPortal } from "react-dom";

// The brand's base duration for dialogs, on its lock curve: a decided
// start and a long settle, with no overshoot.
const TRANSITION_MS = 240;

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  /** "sm" (default) is the usual centered dialog. "full" fills the viewport
   * with a generous margin, for content that wants real width — a split
   * form/code layout, say — rather than a compact card. */
  size?: "sm" | "md" | "wide" | "lg" | "full";
}

/**
 * Bare modal shell: owns the overlay, centering, and the reveal/dismiss
 * transition only. Children own all of their own look and feel.
 */
type Phase = "closed" | "entering" | "open" | "closing";

const SIZE_STYLES: Record<NonNullable<ModalProps["size"]>, string> = {
  sm: "max-w-md w-full m-8",
  md: "max-w-lg w-full m-8",
  /** A roomy dialog that grows with its content, such as Add a skill. */
  wide: "max-w-2xl w-full m-8",
  lg: "w-[calc(100%-2rem)] max-w-5xl h-[min(44rem,calc(100%-2rem))]",
  full: "w-[calc(100%-4rem)] h-[calc(100%-4rem)] max-w-none",
};

export function Modal({ open, onClose, children, size = "sm" }: ModalProps) {
  const [phase, setPhase] = useState<Phase>(open ? "entering" : "closed");
  const [prevOpen, setPrevOpen] = useState(open);

  // Adjust phase when `open` changes, during render rather than in an
  // effect — the pattern React recommends for resetting state from a prop
  // change instead of an extra render pass through useEffect.
  if (open !== prevOpen) {
    setPrevOpen(open);
    setPhase(open ? "entering" : "closing");
  }

  useEffect(() => {
    if (phase === "entering") {
      const raf = requestAnimationFrame(() => setPhase("open"));
      return () => cancelAnimationFrame(raf);
    }
    if (phase === "closing") {
      const timeout = setTimeout(() => setPhase("closed"), TRANSITION_MS);
      return () => clearTimeout(timeout);
    }
  }, [phase]);

  const mounted = phase !== "closed";
  const visible = phase === "open";

  useEffect(() => {
    if (!mounted) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [mounted, onClose]);

  if (!mounted) return null;

  return createPortal(
    <div className="fixed inset-0 z-50 flex w-full h-full items-center justify-center">
      <div
        aria-hidden="true"
        onClick={onClose}
        className={`absolute inset-0 bg-graphite-950/60 h-full w-full transition-opacity duration-240 ease-lock ${
          visible ? "opacity-100" : "opacity-0"
        }`}
      />
      <div
        role="dialog"
        aria-modal="true"
        className={`relative transition-[translate,opacity] duration-240 ease-lock ${
          SIZE_STYLES[size]
        } ${visible ? "translate-y-0 opacity-100" : "translate-y-2 opacity-0"}`}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}
