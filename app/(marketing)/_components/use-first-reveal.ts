"use client";

import { type RefObject, useEffect, useState } from "react";

/**
 * Whether an element has been seen: false until a third of it is in view,
 * then true for good. An entrance runs off it once, in site.css, and skips
 * itself under reduced motion, as the skill demand chart's does
 * (.site-chart).
 */
export function useFirstReveal(ref: RefObject<HTMLElement | null>): boolean {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        setSeen(true);
        observer.disconnect();
      },
      { threshold: 0.3 },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return seen;
}
