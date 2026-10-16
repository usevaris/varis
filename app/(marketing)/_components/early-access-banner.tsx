import Link from "next/link";

/**
 * The strip above the navigation, and the one loud thing on the page: a
 * band of flowing colour, a glass chip, and a big number, with a sweep of
 * light across it shortly after load. The styles are .launch-band in
 * site.css. Never give it a class with "promo", "banner", or "ad" in it:
 * ad blockers hide elements with names like those.
 *
 * $5 is the signup grant, 50,000 credits, set in
 * supabase/schemas/public/helpers/handle_new_user.sql. Change both together.
 */
export function EarlyAccessBanner() {
  return (
    <Link href="/sign-up" className="launch-band group block shrink-0">
      <span className="mx-auto flex min-h-14 max-w-7xl items-center justify-center gap-3 px-4 py-2.5 sm:gap-4 sm:px-6">
        <span className="launch-chip hidden shrink-0 rounded-full px-3 py-1 text-[13px] font-semibold tracking-[0.01em] sm:inline">
          Early access
        </span>
        <span className="launch-text text-[15px] leading-tight font-medium sm:text-[16.5px]">
          Get{" "}
          <span className="launch-amount inline-block align-[-0.12em] text-[1.5em] leading-none font-bold tracking-[-0.03em]">
            $5
          </span>{" "}
          in free credits<span className="hidden sm:inline"> to try Varis</span>.
        </span>
        <span className="press inline-flex shrink-0 items-center gap-1 rounded-full bg-white px-3.5 py-1.5 text-[13.5px] font-semibold text-[#1d1d1f] shadow-[0_2px_10px_rgb(0_0_0/0.18)] sm:px-4 sm:text-[14px]">
          Get started
          <span aria-hidden className="transition-transform duration-200 group-hover:translate-x-0.5">
            →
          </span>
        </span>
      </span>
    </Link>
  );
}
