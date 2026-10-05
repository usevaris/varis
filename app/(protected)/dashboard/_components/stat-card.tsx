"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { Skeleton } from "@/app/_shared/components/skeleton";

// The repeated unit on the home page: one number, what it means, and
// optionally somewhere to go. Nothing in components/ did this — DataTable is
// for rows and MetadataItem is for a detail panel's label/value grid, neither
// of which carries a card, a link target, or its own loading state.

export function StatCard({
  label,
  value,
  hint,
  href,
  onClick,
  action,
  emphasis = false,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  href?: string;
  /** Makes the card a button, for opening a panel on this page. */
  onClick?: () => void;
  /**
   * A small control in the top-right corner, such as Top up. Not combined
   * with href: a button inside a link is invalid HTML.
   */
  action?: ReactNode;
  /** The one number a section leads with, rendered larger. */
  emphasis?: boolean;
}) {
  const body = (
    <>
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs text-fg/60">{label}</p>
        {action}
      </div>
      <p
        className={`tabular-nums ${
          emphasis ? "text-3xl font-semibold" : "text-xl font-medium"
        }`}
      >
        {value}
      </p>
      {hint && <div className="text-xs text-fg/60">{hint}</div>}
    </>
  );

  const className =
    "flex flex-col gap-1.5 rounded-2xl border border-fg/8 p-4 min-w-0";

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`${className} cursor-pointer text-left transition-colors hover:bg-fg/5`}
      >
        {body}
      </button>
    );
  }

  if (href) {
    return (
      <Link
        href={href}
        className={`${className} transition-colors hover:bg-fg/5`}
      >
        {body}
      </Link>
    );
  }

  return <div className={className}>{body}</div>;
}

export function StatCardSkeleton({ count = 3 }: { count?: number }) {
  return (
    <>
      {Array.from({ length: count }, (_, i) => (
        <div
          key={i}
          className="flex flex-col gap-2 rounded-2xl border border-fg/8 p-4"
        >
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-7 w-24" />
        </div>
      ))}
    </>
  );
}

export function Section({
  title,
  description,
  children,
}: {
  title?: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3">
      <div>
        {title && <h2 className="text-sm font-semibold text-fg">{title}</h2>}
        {description && <p className="text-xs text-fg/60">{description}</p>}
      </div>
      {children}
    </section>
  );
}

export function SectionError({ children }: { children: ReactNode }) {
  return <p className="text-sm text-red-600">{children}</p>;
}
