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
          emphasis ? "text-3xl font-medium" : "text-xl font-medium"
        }`}
      >
        {value}
      </p>
      {hint && <div className="text-xs text-fg/60">{hint}</div>}
    </>
  );

  const className =
    "flex flex-col gap-1.5 border border-fg/8 p-4 min-w-0";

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
          className="flex flex-col gap-2 border border-fg/8 p-4"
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
  action,
  children,
}: {
  title?: string;
  description?: string;
  /** A control at the right end of the heading, such as a button. */
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-end justify-between gap-4">
        <div className="min-w-0">
          {title && <h2 className="text-sm font-medium text-fg">{title}</h2>}
          {description && <p className="text-xs text-fg/60">{description}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function SectionError({ children }: { children: ReactNode }) {
  return <p className="text-sm text-danger">{children}</p>;
}
