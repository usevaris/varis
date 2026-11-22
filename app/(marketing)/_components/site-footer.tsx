import Link from "next/link";
import { getLogo } from "@/lib/brand";
import { newTabProps, SITE_FOOTER_LINKS } from "./site-links";

/**
 * The foot of the frame, across the sidebar and the main column alike, in
 * three parts: the mark and tagline on the left, the links centred on the
 * frame, and the copyright on the right. The two outer columns share the
 * remaining width equally, so the links sit on the frame's centre whatever
 * the outer parts' widths. On a wide screen the mark lines up with the
 * sidebar's items, and the right side mirrors its padding. On a phone the
 * parts stack.
 */
export function SiteFooter() {
  return (
    <footer className="site-tick-end site-tick-end-right border-t border-line lg:border-x">
      <div className="flex flex-col gap-8 px-4 py-12 sm:grid sm:grid-cols-[1fr_auto_1fr] sm:items-end sm:px-8 lg:px-5">
        <div>
          {getLogo("sm", { scheme: "light", form: "mark" })}
          <p className="mt-4 text-[13px] text-muted">Sell to agents.</p>
        </div>
        <ul className="flex flex-wrap gap-x-6 gap-y-2 text-[14px] sm:justify-center">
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
        <p className="text-[13px] text-muted sm:justify-self-end">
          © {new Date().getFullYear()} Varis
        </p>
      </div>
    </footer>
  );
}
