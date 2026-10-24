import Link from "next/link";

/**
 * The strip above the navigation: a slim band of deep blue with one line
 * and one button. The styles are .launch-band in site.css. Never give it a
 * class with "promo", "banner", or "ad" in it: ad blockers hide elements
 * with names like those.
 *
 * $2 is the first-action grant, 20,000 credits, set in
 * supabase/schemas/private/helpers/grant_first_action_credits.sql. Change both
 * together.
 */
export function EarlyAccessBanner() {
  return (
    <Link href="/sign-up" className="launch-band group block shrink-0">
      <span className="mx-auto flex min-h-10 max-w-7xl items-center justify-center gap-3 px-4 py-1.5 sm:gap-4 sm:px-6">
        <span className="text-[13.5px] leading-tight font-medium sm:text-[14px]">
          <span className="hidden sm:inline">Early access.{" "}</span>
          {/* The space lives inside the hidden span, so phones read
              "credit." with no gap before the full stop. */}
          Get $2 free credit
          <span className="hidden sm:inline"> to try Varis</span>.
        </span>
        <span className="launch-band-button press inline-flex shrink-0 items-center gap-1 px-3 py-1 text-[13px] font-semibold">
          Get started
        </span>
      </span>
    </Link>
  );
}
