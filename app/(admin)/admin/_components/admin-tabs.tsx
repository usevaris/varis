"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

// One tab per area. Short paths, since only you type them.

const TABS = [
  { title: "Overview", href: "/admin" },
  { title: "Finance", href: "/admin/f" },
  { title: "Invocations", href: "/admin/i" },
  { title: "Services", href: "/admin/s" },
  { title: "Users", href: "/admin/u" },
] as const;

export function AdminTabs() {
  const pathname = usePathname();

  return (
    <nav className="flex min-w-0 gap-0.5 overflow-x-auto">
      {TABS.map(({ title, href }) => {
        // /admin is every tab's prefix, so Overview matches exactly.
        const isSelected = href === "/admin"
          ? pathname === href
          : pathname.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={isSelected ? "page" : undefined}
            className={`whitespace-nowrap px-3 py-1.5 text-sm transition-colors duration-[80ms] ${
              isSelected
                ? "bg-fg/5 font-medium border-b-2 border-accent"
                : "text-fg/70 hover:bg-fg/5 hover:text-fg"
            }`}
          >
            {title}
          </Link>
        );
      })}
    </nav>
  );
}
