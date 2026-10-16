"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

const STORAGE_KEY = "varis-cookie-notice";

/**
 * Says Varis uses only essential cookies. There's nothing to accept or
 * decline: signing in needs them. Floats in a corner, never over the content
 * as a wall, and stays dismissed in this browser once closed.
 */
export function CookieNotice() {
  // Mounted and not yet dismissed. Starts hidden, so the server and the first
  // client render agree, and a returning visitor never sees it flash.
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (readDismissed()) return;
    const timer = window.setTimeout(() => setOpen(true), 900);
    return () => window.clearTimeout(timer);
  }, []);

  function dismiss() {
    setOpen(false);
    try {
      localStorage.setItem(STORAGE_KEY, "ok");
    } catch {
      // Storage can be blocked; the notice just comes back next visit.
    }
  }

  return (
    <div
      role="region"
      aria-label="Cookie notice"
      aria-hidden={!open}
      data-state={open ? "open" : "hidden"}
      className="cookie-notice fixed right-4 bottom-4 left-4 z-50 flex items-center gap-4 rounded-2xl border border-line py-3 pr-3 pl-4 sm:right-auto sm:max-w-[380px]"
    >
      <p className="text-[13.5px] leading-snug text-fg/70">
        We only use essential cookies, the ones that keep you signed in.{" "}
        <Link
          href="/legal/privacy"
          tabIndex={open ? 0 : -1}
          className="whitespace-nowrap text-fg underline decoration-fg/25 underline-offset-2 hover:decoration-fg/60"
        >
          Privacy policy
        </Link>
      </p>
      <button
        type="button"
        onClick={dismiss}
        tabIndex={open ? 0 : -1}
        className="press shrink-0 cursor-pointer rounded-full bg-fg px-4 py-2 text-[13px] font-medium text-bg hover:opacity-85"
      >
        Ok
      </button>
    </div>
  );
}

function readDismissed(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === "ok";
  } catch {
    return false;
  }
}
