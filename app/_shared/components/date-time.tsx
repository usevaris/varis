"use client";

import { useEffect, useState } from "react";
import { formatExactDateTime, formatRelativeTime } from "@/lib/format";
import { FloatingTooltip } from "./tooltip";

/** How often a shown time rereads the clock, so "Just now" moves on. */
const REFRESH_MS = 60_000;

/**
 * Every date and time the dashboard shows: relative ("5 mins ago",
 * "Yesterday"), with the exact moment ("3 Dec 2026 at 12:44:53") on hover.
 * A dash when there's none, such as a call that hasn't finished.
 *
 * `inline` starts it in lower case, for the middle of a sentence:
 * "last used yesterday".
 */
export function DateTime(
  { value, inline = false }: { value: string | null; inline?: boolean },
) {
  const [now, setNow] = useState(() => new Date());
  const [anchor, setAnchor] = useState<DOMRect | null>(null);

  useEffect(() => {
    if (!value) return;
    const timer = setInterval(() => setNow(new Date()), REFRESH_MS);
    return () => clearInterval(timer);
  }, [value]);

  if (!value) return <>—</>;

  const relative = formatRelativeTime(value, now);
  const exact = formatExactDateTime(value);
  return (
    <time
      dateTime={value}
      aria-label={exact}
      onMouseEnter={(event) =>
        setAnchor(event.currentTarget.getBoundingClientRect())}
      onMouseLeave={() => setAnchor(null)}
      // The server's clock and time zone differ from the viewer's, so the
      // first render's words can too; the browser's own render wins.
      suppressHydrationWarning
    >
      {inline ? relative[0].toLowerCase() + relative.slice(1) : relative}
      {anchor && <FloatingTooltip label={exact} anchor={anchor} />}
    </time>
  );
}
