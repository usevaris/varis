import { ArrowUpRight } from "lucide-react";

/** A resource to open in a new tab: a title, what it holds, and an arrow. */
export function LinkCard({
  title,
  description,
  href,
}: {
  title: string;
  description: string;
  href: string;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="group flex flex-col gap-1.5 rounded-2xl border border-fg/8 p-4 transition-colors hover:bg-fg/5"
    >
      <span className="flex items-center justify-between gap-3 text-sm font-semibold">
        {title}
        <ArrowUpRight
          aria-hidden
          className="size-4 text-fg/40 transition-[color,transform] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-fg"
        />
      </span>
      <span className="text-sm text-fg/60">{description}</span>
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  );
}
