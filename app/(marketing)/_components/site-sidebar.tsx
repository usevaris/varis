"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { getLogo } from "@/lib/brand";
import {
  JOIN_LINK,
  newTabProps,
  SIGN_IN_LINK,
  SITE_NAV_LINKS,
  type SiteLink,
} from "./site-links";

/**
 * The website's navigation. On a wide screen it is a column down the left of
 * the frame, sticky while the page scrolls. On a phone it is a header with
 * the logo and a Menu button that opens the same links over the page.
 */
export function SiteSidebar() {
  return (
    <>
      <DesktopSidebar />
      <MobileHeader />
    </>
  );
}

function DesktopSidebar() {
  const pathname = usePathname();
  return (
    <aside className="site-tick site-tick-right sticky top-0 hidden h-dvh flex-col border-x border-line px-8 pt-36 pb-10 lg:flex">
      <Link href="/" aria-label="Varis home" className="self-start">
        {getLogo("md", { scheme: "light" })}
      </Link>

      <nav aria-label="Main" className="mt-12">
        <NavList pathname={pathname} />
      </nav>

      <div className="mt-6 flex flex-col items-start gap-5 border-t border-line pt-6">
        <Link
          href={SIGN_IN_LINK.href}
          className="text-[15px] text-fg/70 transition-colors hover:text-fg"
        >
          {SIGN_IN_LINK.label}
        </Link>
        <JoinButton />
      </div>
    </aside>
  );
}

function MobileHeader() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const menuId = useId();

  // Every link in the menu closes it on click (onNavigate), including the
  // intake anchor, which doesn't change the path.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    // The page behind the menu shouldn't scroll under a finger.
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = overflow;
    };
  }, [open]);

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-page lg:hidden">
      <div className="flex h-15 items-center justify-between px-4 sm:px-6">
        <Link href="/" aria-label="Varis home">
          {getLogo("sm", { scheme: "light" })}
        </Link>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={menuId}
          onClick={() => setOpen((isOpen) => !isOpen)}
          className="press -mr-2 h-10 cursor-pointer px-2 text-[15px] text-fg"
        >
          {open ? "Close" : "Menu"}
        </button>
      </div>

      <div
        id={menuId}
        data-state={open ? "open" : "closed"}
        inert={!open}
        className="site-menu fixed inset-x-0 top-15 bottom-0 overflow-y-auto border-t border-line bg-page px-4 pt-8 pb-12 sm:px-6"
      >
        <nav aria-label="Main">
          <NavList pathname={pathname} large onNavigate={() => setOpen(false)} />
        </nav>
        <div className="mt-8 flex flex-col items-start gap-6 border-t border-line pt-8">
          <Link href={SIGN_IN_LINK.href} className="text-[1.25rem] text-fg/70">
            {SIGN_IN_LINK.label}
          </Link>
          <JoinButton onNavigate={() => setOpen(false)} />
        </div>
      </div>
    </header>
  );
}

function NavList({
  pathname,
  large = false,
  onNavigate,
}: {
  pathname: string;
  large?: boolean;
  /** Same-page links, like the intake anchor, don't change the path. */
  onNavigate?: () => void;
}) {
  return (
    <ul className={large ? "space-y-4" : "space-y-1.5"}>
      {SITE_NAV_LINKS.map((link) => (
        <li key={link.href}>
          <NavItem
            link={link}
            active={!link.external && pathname === link.href}
            large={large}
            onNavigate={onNavigate}
          />
        </li>
      ))}
    </ul>
  );
}

function NavItem({
  link,
  active,
  large,
  onNavigate,
}: {
  link: SiteLink;
  active: boolean;
  large: boolean;
  onNavigate?: () => void;
}) {
  return (
    <Link
      href={link.href}
      {...newTabProps(link)}
      aria-current={active ? "page" : undefined}
      onClick={onNavigate}
      className={`relative inline-flex items-center transition-colors ${
        large ? "text-[1.5rem]" : "text-[15px] leading-7"
      } ${active ? "text-link" : "text-fg/80 hover:text-fg"}`}
    >
      {/* The active marker: a short orange rule left of the label. */}
      {active && (
        <span
          aria-hidden
          className="absolute top-1/2 -left-3.5 h-[1.1em] w-0.5 -translate-y-1/2 bg-brand"
        />
      )}
      {link.label}
      {link.external && <span className="sr-only"> (opens in a new tab)</span>}
    </Link>
  );
}

function JoinButton({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <Link
      href={JOIN_LINK.href}
      onClick={onNavigate}
      className="press inline-flex h-10 items-center border border-fg px-4 text-[15px] whitespace-nowrap text-fg hover:bg-fg hover:text-bg"
    >
      {JOIN_LINK.label}
    </Link>
  );
}
