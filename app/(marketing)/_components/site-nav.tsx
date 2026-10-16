"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { getLogo } from "@/lib/brand";
import { COMMUNITY_URL, DOCS_PATH, GITHUB_URL } from "@/lib/constants";
import { Container } from "./container";
import { GitHubMark } from "./github-mark";

/**
 * The website's navigation bar. A translucent material over the page; its
 * hairline appears only once something has scrolled underneath it.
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

        <nav className="flex items-center gap-1 text-[14px]">
          <NavLink href={DOCS_PATH} display="hidden sm:inline-flex">
            Docs
          </NavLink>
          <NavLink href={COMMUNITY_URL} display="hidden md:inline-flex">
            Community
          </NavLink>
          <a
            href={GITHUB_URL}
            aria-label="Varis on GitHub"
            className="press inline-flex size-9 items-center justify-center rounded-full text-fg/60 hover:bg-fg/5 hover:text-fg"
          >
            <GitHubMark />
          </a>
          <span aria-hidden className="mx-1.5 hidden h-4 w-px bg-line-strong sm:block" />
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
  children,
}: {
  href: string;
  /** Display utilities, in full: a link hidden on phones passes its own. */
  display?: string;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      className={`press h-9 items-center rounded-full px-3 whitespace-nowrap text-fg/65 hover:bg-fg/5 hover:text-fg ${display}`}
    >
      {children}
    </Link>
  );
}
