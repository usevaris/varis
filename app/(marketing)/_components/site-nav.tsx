"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { getLogo } from "@/lib/brand";
import { COMMUNITY_URL, DOCS_PATH, GITHUB_URL } from "@/lib/constants";
import { Container } from "./container";
import { GitHubMark } from "./github-mark";

/**
 * The website's navigation bar. A translucent material over the page that
 * fades into the content once something has scrolled underneath it.
 */
export function SiteNav() {
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const update = () => setScrolled(window.scrollY > 4);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);

  return (
    <header
      data-scrolled={scrolled}
      className="nav-material sticky top-0 z-50"
    >
      <Container className="flex h-15 items-center justify-between gap-4">
        <Link href="/" aria-label="Varis home" className="flex items-center">
          {getLogo("lg")}
        </Link>

        <nav className="flex items-center gap-2 text-[14px]">
          <NavLink href={DOCS_PATH} display="hidden sm:inline-flex" newTab>
            Docs
          </NavLink>
          <NavLink href={COMMUNITY_URL} display="hidden md:inline-flex" newTab>
            Community
          </NavLink>
          <a
            href={GITHUB_URL}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Varis on GitHub (opens in a new tab)"
            className="press inline-flex size-9 items-center justify-center rounded-full text-fg/60 hover:bg-fg/5 hover:text-fg"
          >
            <GitHubMark />
          </a>
          <span aria-hidden className="mx-1 hidden h-4 w-px bg-line-strong sm:block" />
          <NavLink href="/sign-in">Sign in</NavLink>
          <Link
            href="/sign-up"
            className="press ml-1 inline-flex h-9 items-center rounded-full bg-fg px-4 font-medium whitespace-nowrap text-bg hover:opacity-85"
          >
            Get started
          </Link>
        </nav>
      </Container>
    </header>
  );
}

function NavLink({
  href,
  display = "inline-flex",
  newTab = false,
  children,
}: {
  href: string;
  /** Display utilities, in full: a link hidden on phones passes its own. */
  display?: string;
  /** Docs, Community, and GitHub open in a new tab; signing in doesn't. */
  newTab?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      {...(newTab ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      className={`press h-9 items-center rounded-full px-3.5 whitespace-nowrap text-fg/65 hover:bg-fg/5 hover:text-fg ${display}`}
    >
      {children}
    </Link>
  );
}
