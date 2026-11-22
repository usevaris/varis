import Link from "next/link";
import { getLogo } from "@/lib/brand";
import { newTabProps, SITE_FOOTER_LINKS } from "./site-links";

/** The foot of the main column: the logo, the tagline, and the legal links. */
export function SiteFooter() {
  return (
    <footer className="border-t border-line px-4 py-12 sm:px-8 lg:px-12">
      <div className="flex flex-col gap-8 sm:flex-row sm:items-end sm:justify-between">
        <div>
          {getLogo("sm", { scheme: "light" })}
          <p className="mt-3 text-[14px] text-muted">Sell to agents.</p>
        </div>
        <ul className="flex flex-wrap gap-x-6 gap-y-2 text-[14px]">
          {SITE_FOOTER_LINKS.map((link) => (
            <li key={link.href}>
              <Link
                href={link.href}
                {...newTabProps(link)}
                className="text-fg/60 transition-colors hover:text-fg"
              >
                {link.label}
              </Link>
            </li>
          ))}
        </ul>
      </div>
      <p className="mt-10 text-[13px] text-muted">© {new Date().getFullYear()} Varis</p>
    </footer>
  );
}
