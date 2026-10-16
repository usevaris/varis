"use client";

import { type ReactNode, useLayoutEffect, useRef } from "react";

/**
 * A computer screen: a 16:9 window with no title bar, showing an app drawn
 * at a real desktop size (1280 by 720) and scaled to fit. On a narrow screen
 * it stops shrinking at `minScale`, so text stays legible, and crops to the
 * area around `focus` instead, keeping the 16:9 frame.
 *
 * Purely a picture: hidden from assistive technology and described by
 * `label`.
 */

const WIDTH = 1280;
const HEIGHT = 720;

export function Screen({
  label,
  focus = { x: WIDTH / 2, y: HEIGHT / 2 },
  minScale = 0.5,
  className = "",
  children,
}: {
  /** What the picture shows, for screen readers. */
  label: string;
  /** The point to keep in view when cropping, in design pixels. */
  focus?: { x: number; y: number };
  minScale?: number;
  className?: string;
  children: ReactNode;
}) {
  const frame = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLDivElement>(null);

  // Writes the transform straight to the canvas: it changes with every
  // resize, and nothing else on the page depends on it.
  useLayoutEffect(() => {
    const outer = frame.current;
    const inner = canvas.current;
    if (!outer || !inner) return;

    const fit = () => {
      const width = outer.clientWidth;
      const height = outer.clientHeight;
      const scale = Math.max(width / WIDTH, minScale);
      const x = clamp(width / 2 - focus.x * scale, width - WIDTH * scale, 0);
      const y = clamp(height / 2 - focus.y * scale, height - HEIGHT * scale, 0);
      inner.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
    };

    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(outer);
    return () => observer.disconnect();
  }, [focus.x, focus.y, minScale]);

  return (
    <figure
      ref={frame}
      role="img"
      aria-label={label}
      className={`window relative aspect-video w-full overflow-hidden ${className}`}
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

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}
