"use client";

import { type ReactNode, useLayoutEffect, useRef } from "react";

/**
 * A computer screen: a 16:9 window with no title bar, showing an app drawn
 * at a real desktop size (1280 by 720) and scaled to the frame's width.
 *
 * Like a real screenshot on a product page, a screen is usually larger than
 * the stage it sits on: the stage positions it so the part that matters is
 * in view, and clips the rest. The stage decides that crop with the frame's
 * position and width, per breakpoint.
 *
 * Purely a picture: hidden from assistive technology and described by
 * `label`.
 */

const WIDTH = 1280;
const HEIGHT = 760;

export function Screen({
  label,
  className = "",
  children,
}: {
  /** What the picture shows, for screen readers. */
  label: string;
  className?: string;
  children: ReactNode;
}) {
  const frame = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLDivElement>(null);

  // Writes the scale straight to the canvas: it changes with every resize,
  // and nothing else on the page depends on it.
  useLayoutEffect(() => {
    const outer = frame.current;
    const inner = canvas.current;
    if (!outer || !inner) return;

    const fit = () => {
      inner.style.transform = `scale(${outer.clientWidth / WIDTH})`;
    };

    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(outer);
    return () => observer.disconnect();
  }, []);

  return (
    <figure
      ref={frame}
      role="img"
      aria-label={label}
      className={`window aspect-video overflow-hidden ${className}`}
    >
      <div
        ref={canvas}
        aria-hidden
        style={{ width: WIDTH, height: HEIGHT }}
        className="absolute top-0 left-0 origin-top-left"
      >
        {children}
      </div>
    </figure>
  );
}
