"use client";

import React, {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { ChevronsRight, X } from "lucide-react";

/**
 * Right-hand side panel over a dimmed page. Owns the overlay, the slide
 * transition, focus, scroll lock, and dismissal. Children own their content.
 *
 * The motion is CSS transitions on translate and opacity only (Tailwind v4
 * translate-x-* sets the `translate` property, not `transform`), so it runs on
 * the compositor and an interrupted open or close retargets from wherever the
 * panel is instead of restarting. Pair it with useSidePanel so the content
 * stays rendered while the panel slides out.
 */

/** Enter settles on the drawer curve; exit is quicker because the user is done. */
const ENTER_MS = 320;
const EXIT_MS = 220;

type Phase = "closed" | "entering" | "open" | "closing";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export interface SidePanelProps {
  open: boolean;
  onClose: () => void;
  /** Header title. Leave it out when the content leads with its own heading;
   * the close button then floats over the top-right corner instead. */
  title?: ReactNode;
  /** Secondary line under the title. Ignored without a title. */
  description?: ReactNode;
  /** Accessible name for the dialog when there is no string title. */
  label?: string;
  children: ReactNode;
}

/**
 * Open and close state for a SidePanel, plus the value it shows. The value
 * survives close, so the panel's content stays in place during the exit
 * transition rather than blanking mid-slide.
 */
export function useSidePanel<T>() {
  const [state, setState] = useState<{ value: T | null; open: boolean }>({
    value: null,
    open: false,
  });

  const show = useCallback((value: T) => setState({ value, open: true }), []);
  const close = useCallback(
    () => setState((prev) => ({ ...prev, open: false })),
    [],
  );

  return { value: state.value, open: state.open, show, close };
}

export function SidePanel({
  open,
  onClose,
  title,
  description,
  label,
  children,
}: SidePanelProps) {
  const [phase, setPhase] = useState<Phase>(open ? "entering" : "closed");
  const [prevOpen, setPrevOpen] = useState(open);
  const panelRef = useRef<HTMLDivElement>(null);

  // Same pattern as Modal: derive the phase from `open` during render.
  if (open !== prevOpen) {
    setPrevOpen(open);
    setPhase(open ? "entering" : "closing");
  }

  useEffect(() => {
    if (phase === "entering") {
      const raf = requestAnimationFrame(() => {
        // Commit the off-screen start position before moving, or the browser
        // can collapse both styles into one frame and the panel just appears.
        panelRef.current?.getBoundingClientRect();
        setPhase("open");
      });
      return () => cancelAnimationFrame(raf);
    }
    if (phase === "closing") {
      const timeout = setTimeout(() => setPhase("closed"), EXIT_MS);
      return () => clearTimeout(timeout);
    }
  }, [phase]);

  const mounted = phase !== "closed";
  const visible = phase === "open";

  // Latest onClose without re-running the focus effect, so a caller can pass
  // an inline function without focus jumping on every render.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // Scroll lock, Escape, a Tab trap, and focus handoff for as long as the
  // panel is mounted.
  useEffect(() => {
    if (!mounted) return;

    const previouslyFocused = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panelRef.current?.focus({ preventScroll: true });

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        onCloseRef.current();
        return;
      }
      if (e.key !== "Tab" || !panelRef.current) return;

      const focusable = Array.from(
        panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE),
      );
      if (focusable.length === 0) {
        e.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === panelRef.current)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
      previouslyFocused?.focus({ preventScroll: true });
    };
  }, [mounted]);

  if (!mounted) return null;

  const duration = phase === "closing" ? EXIT_MS : ENTER_MS;

  return createPortal(
    <div className="fixed inset-0 z-50">
      <div
        aria-hidden="true"
        onClick={onClose}
        style={{ transitionDuration: `${duration}ms` }}
        className={`absolute inset-0 bg-black/40 transition-opacity ease-drawer ${
          visible ? "opacity-100" : "opacity-0"
        }`}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === "string" ? title : label}
        tabIndex={-1}
        style={{ transitionDuration: `${duration}ms` }}
        // Inset by the layout's p-2 gutter and rounded like its card, so the
        // panel reads as a second card rather than covering the frame.
        className={`absolute inset-y-2 right-2 flex w-[calc(100%-1rem)] sm:w-[520px] flex-col overflow-hidden rounded-r-2xl border-l border-fg/8 bg-bg shadow-lg outline-none will-change-[translate] transition-[translate,opacity] ease-drawer ${
          visible
            ? "translate-x-0 opacity-100"
            // Past its own width plus the gutter and shadow, so nothing
            // peeks at the edge. Reduced motion keeps the fade, drops the slide.
            : "translate-x-[calc(100%+3rem)] motion-reduce:translate-x-0 motion-reduce:opacity-0"
        }`}
      >
        {title
          ? (
            <div className="flex items-start justify-between gap-4 border-b border-fg/5 px-6 py-5">
              <div className="min-w-0">
                <h2 className="truncate text-sm font-semibold">{title}</h2>
                {description && (
                  <div className="mt-1 text-xs text-fg/60">{description}</div>
                )}
              </div>
              <CloseButton onClick={onClose} className="-mr-1.5" />
            </div>
          )
          : (
            <CloseButton
              onClick={onClose}
              className="absolute left-2 top-2 z-10"
              icon={<ChevronsRight size={16} />}
            />
          )}

        <div className="flex-1 overflow-y-auto overscroll-contain px-6 pb-4 pt-4">
          {children}
        </div>
      </div>
    </div>,
    document.body,
  );
}

function CloseButton({
  onClick,
  className,
  icon = <X size={16} />,
}: {
  onClick: () => void;
  className?: string;
  icon?: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title="Close panel"
      onClick={onClick}
      aria-label="Close panel"
      className={`shrink-0 cursor-pointer rounded-full bg-bg p-1.5 text-fg/60 transition-colors hover:bg-fg/5 hover:text-fg ${
        className ?? ""
      }`}
    >
      {icon}
    </button>
  );
}
