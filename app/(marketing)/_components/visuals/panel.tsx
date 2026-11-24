import type { ReactNode } from "react";

/**
 * The frame every mock-up sits in: a white panel with a hairline border, a
 * title bar, and the "Example" label, so no name or figure inside reads as a
 * real customer or a real result. Flat and square, as the brand draws
 * everything.
 */
export function Panel({
  title,
  children,
  className = "",
}: {
  title: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <figure className={`border border-line bg-bg ${className}`}>
      <figcaption className="flex items-center justify-between gap-4 border-b border-line px-4 py-2.5">
        <span className="min-w-0 truncate text-[13px] text-fg/70">{title}</span>
        <ExampleLabel />
      </figcaption>
      {children}
    </figure>
  );
}

export function ExampleLabel() {
  return <span className="site-label shrink-0">Example</span>;
}

/** A label and value on one line, with a hairline under it. */
export function PanelRow({
  label,
  value,
  emphasis = false,
  className = "",
}: {
  label: ReactNode;
  value: ReactNode;
  /** Paid amounts are orange 700, the brand's colour for text on light. */
  emphasis?: boolean;
  className?: string;
}) {
  return (
    <div
      className={`flex items-baseline justify-between gap-4 border-b border-line px-4 py-3 text-[14px] last:border-b-0 ${className}`}
    >
      <span className="min-w-0 text-fg/75">{label}</span>
      <span className={`shrink-0 tabular-nums ${emphasis ? "text-link" : "text-fg"}`}>
        {value}
      </span>
    </div>
  );
}
