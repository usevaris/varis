"use client";

import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";

/**
 * Rises into place the first time it scrolls into view. site.css hides it
 * only when scripts run and the reader hasn't asked for less motion, so the
 * content is always there without either. `delay` staggers siblings, in
 * milliseconds.
 */
export function Reveal({
  children,
  delay = 0,
  className = "",
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    return observeOnce(node, () => setSeen(true));
  }, []);

  return (
    <div
      ref={ref}
      data-reveal={seen ? "shown" : "hidden"}
      style={{ "--reveal-delay": `${delay}ms` } as CSSProperties}
      className={className}
    >
      {children}
    </div>
  );
}

/**
 * Calls `onSeen` once, when the node is a little way into the viewport. One
 * observer serves every caller on the page.
 */
export function observeOnce(node: Element, onSeen: () => void): () => void {
  callbacks.set(node, onSeen);
  shared ??= new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        callbacks.get(entry.target)?.();
        callbacks.delete(entry.target);
        shared?.unobserve(entry.target);
      }
    },
    { rootMargin: "0px 0px -12% 0px" },
  );
  shared.observe(node);
  return () => {
    callbacks.delete(node);
    shared?.unobserve(node);
  };
}

let shared: IntersectionObserver | null = null;
const callbacks = new Map<Element, () => void>();
