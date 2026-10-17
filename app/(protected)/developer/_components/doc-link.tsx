import { ArrowUpRight } from "lucide-react";

/**
 * A link out to the docs or the community. Always a new tab, so the
 * dashboard stays where it was.
 */
export function DocLink({
  href,
  className = "",
  children,
}: {
  href: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={`inline-flex items-center gap-1 self-start text-sm font-medium text-blue-600 hover:underline hover:underline-offset-4 dark:text-blue-400 ${className}`}
    >
      {children}
      <ArrowUpRight aria-hidden className="size-3.5" />
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}
