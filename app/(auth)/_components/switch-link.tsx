"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { safeNextPath } from "@/lib/auth/next-path";

/**
 * The "Sign up" link on sign-in, and the reverse, carrying ?next= across so a
 * developer who arrived from the CLI's approval link and has no account yet
 * still lands back on it.
 */
function SwitchLinkInner(
  { href, children }: { href: string; children: React.ReactNode },
) {
  const next = safeNextPath(useSearchParams().get("next"));
  const target = next ? `${href}?next=${encodeURIComponent(next)}` : href;
  return <Link href={target} className="font-medium text-fg">{children}</Link>;
}

/** Suspense because useSearchParams would otherwise opt the page out of prerendering. */
export function SwitchLink(
  { href, children }: { href: string; children: React.ReactNode },
) {
  return (
    <Suspense
      fallback={<Link href={href} className="font-medium text-fg">{children}</Link>}
    >
      <SwitchLinkInner href={href}>{children}</SwitchLinkInner>
    </Suspense>
  );
}
