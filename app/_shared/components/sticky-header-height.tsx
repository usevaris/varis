"use client";

import { useLayoutEffect, useRef } from "react";

/**
 * Put inside a page's sticky header. Measures the header and sets
 * --page-header-height on the page around it, so a table further down can
 * stick its own header just below (data-table.tsx), however tall the page
 * header is: a title alone, or with buttons or filters. Keeps it current as
 * the header resizes.
 */
export function StickyHeaderHeight() {
  const marker = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const header = marker.current?.parentElement;
    const page = header?.parentElement;
    if (!header || !page) return;
    const update = () =>
      page.style.setProperty(
        "--page-header-height",
        `${header.offsetHeight}px`,
      );
    update();
    const observer = new ResizeObserver(update);
    observer.observe(header);
    return () => observer.disconnect();
  }, []);

  return <span ref={marker} hidden />;
}
