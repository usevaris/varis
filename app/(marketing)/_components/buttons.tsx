import Link from "next/link";
import type { ReactNode } from "react";

const BASE =
  "press inline-flex h-11 items-center justify-center px-5 text-[15px] whitespace-nowrap";

/**
 * The page's call to action: the one orange fill the brand allows, with
 * graphite text on it.
 */
export function PrimaryButton({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className={`${BASE} bg-brand text-on-brand hover:bg-brand-hover`}>
      {children}
    </Link>
  );
}

/** The quieter action beside it: a graphite outline. */
export function SecondaryButton({
  href,
  external = false,
  children,
}: {
  href: string;
  /** Opens in a new tab, as the docs do everywhere on the website. */
  external?: boolean;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      className={`${BASE} border border-fg text-fg hover:bg-fg hover:text-bg`}
    >
      {children}
      {external && <span className="sr-only"> (opens in a new tab)</span>}
    </Link>
  );
}

export function ButtonRow({ children }: { children: ReactNode }) {
  return <div className="mt-9 flex flex-wrap gap-3">{children}</div>;
}
