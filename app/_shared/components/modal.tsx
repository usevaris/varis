"use client";

import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

const TRANSITION_MS = 200;

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
}

/**
 * Bare modal shell: owns the overlay, centering, and the reveal/dismiss
 * transition only. Children own all of their own look and feel.
 */
type Phase = "closed" | "entering" | "open" | "closing";

export function Modal({ open, onClose, children }: ModalProps) {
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
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div
        aria-hidden="true"
        onClick={onClose}
        className={`absolute inset-0 bg-black/40 transition-opacity duration-200 ${
          visible ? "opacity-100" : "opacity-0"
        }`}
      />
      <div
        role="dialog"
        aria-modal="true"
        className={`relative transition-all duration-200 ${
          visible ? "scale-100 opacity-100" : "scale-95 opacity-0"
        }`}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}
