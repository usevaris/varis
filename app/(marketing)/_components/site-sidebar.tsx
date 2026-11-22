"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { type CSSProperties, useEffect, useId, useState } from "react";
import { getLogo } from "@/lib/brand";
import {
  newTabProps,
  type SidebarContent,
  sidebarContentFor,
  type SiteLink,
} from "./site-links";

/**
 * The website's navigation. On a wide screen it is a column down the left of
 * the frame, sticky while the page scrolls. On a phone it is a header with
 * the mark and a Menu button that opens the same links over the page. The
 * legal pages swap the website's links for the legal documents
 * (sidebarContentFor).
 */
export function SiteSidebar() {
  const pathname = usePathname();
  const content = sidebarContentFor(pathname);
  return (
    <>
      <DesktopSidebar content={content} pathname={pathname} />
      <MobileHeader content={content} pathname={pathname} />
    </>
  );
}

function DesktopSidebar(
  { content, pathname }: { content: SidebarContent; pathname: string },
) {
  return (
    <aside className="site-tick site-tick-right sticky top-0 hidden h-dvh flex-col border-x border-line pt-36 pb-10 lg:flex">
      <Link href="/" aria-label="Varis home" className="press mx-3 self-start">
        {getLogo("sm", { scheme: "light", form: "mark" })}
      </Link>

      <nav aria-label={content.label} className="mt-8">
        <NavList links={content.links} pathname={pathname} />
      </nav>

      <div className="mt-6 border-t border-line pt-4">
        <ul>
          {content.actions.map((link) => (
            <li key={link.href}>
              <NavRow link={link} />
            </li>
          ))}
        </ul>
        {content.button && (
          <SidebarButton link={content.button} className="mx-5 mt-4" />
        )}
      </div>
    </aside>
  );
}

function MobileHeader(
  { content, pathname }: { content: SidebarContent; pathname: string },
) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const close = () => setOpen(false);

  // Every link in the menu closes it on click, including the intake anchor,
  // which doesn't change the path.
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
    <header
      data-menu={open ? "open" : "closed"}
      className="site-header sticky top-0 z-40 border-b border-line lg:hidden"
    >
      <div className="flex h-14 items-center justify-between px-4 sm:px-6">
        <Link
          href="/"
          aria-label="Varis home"
          onClick={close}
          className="press"
        >
          {getLogo("sm", { scheme: "light", form: "mark" })}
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
        className="site-menu fixed inset-x-0 top-14 bottom-0 overflow-y-auto border-t border-line bg-page pt-6 pb-12"
      >
        <nav aria-label={content.label}>
          <NavList
            links={content.links}
            pathname={pathname}
            large
            onNavigate={close}
          />
        </nav>
        <div className="mt-6 border-t border-line pt-4">
          <ul>
            {content.actions.map((link) => (
              <li key={link.href}>
                <NavRow link={link} large onNavigate={close} />
              </li>
            ))}
          </ul>
          {content.button && (
            <SidebarButton
              link={content.button}
              onNavigate={close}
              className="mx-4 mt-6 sm:mx-6"
            />
          )}
        </div>
      </div>
    </header>
  );
}

/**
 * The page links, with one orange strip on the frame's left line beside the
 * current page. The strip is a single element that slides to the new row on
 * navigation, so the eye follows it from the page it left to the page it
 * reached.
 */
function NavList({
  links,
  pathname,
  large = false,
  onNavigate,
}: {
  links: SiteLink[];
  pathname: string;
  large?: boolean;
  onNavigate?: () => void;
}) {
  const activeIndex = links.findIndex((link) =>
    !link.external && pathname === link.href
  );
  return (
    <ul className="relative">
      <span
        aria-hidden
        data-active={activeIndex >= 0}
        style={{ "--row": Math.max(activeIndex, 0) } as CSSProperties}
        className={`site-nav-indicator ${large ? "h-12" : "h-8"}`}
      />
      {links.map((link, i) => (
        <li key={link.href}>
          <NavRow
            link={link}
            active={i === activeIndex}
            large={large}
            onNavigate={onNavigate}
          />
        </li>
      ))}
    </ul>
  );
}

/** One full-width row: the label sits a short way in from the frame's line. */
function NavRow({
  link,
  active = false,
  large = false,
  onNavigate,
}: {
  link: SiteLink;
  active?: boolean;
  large?: boolean;
  onNavigate?: () => void;
}) {
  return (
    <Link
      href={link.href}
      {...newTabProps(link)}
      aria-current={active ? "page" : undefined}
      onClick={onNavigate}
      className={`site-nav-row ${
        large ? "h-12 px-4 text-[1.25rem] sm:px-6" : "h-8 px-4 text-[14px]"
      } ${active ? "text-fg" : "text-fg/65 hover:text-fg"}`}
    >
      {link.label}
      {link.external && <span className="sr-only">(opens in a new tab)</span>}
    </Link>
  );
}

function SidebarButton({
  link,
  onNavigate,
  className = "",
}: {
  link: SiteLink;
  onNavigate?: () => void;
  className?: string;
}) {
  return (
    <Link
      href={link.href}
      onClick={onNavigate}
      className={`press inline-flex h-10 items-center border border-fg px-4 text-[14px] whitespace-nowrap text-fg hover:bg-fg hover:text-bg ${className}`}
    >
      {link.label}
    </Link>
  );
}
