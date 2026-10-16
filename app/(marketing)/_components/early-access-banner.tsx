import Link from "next/link";

/**
 * The strip above the navigation. $5 is the signup grant, 50,000 credits,
 * set in supabase/schemas/public/helpers/handle_new_user.sql. Change both
 * together.
 */
export function EarlyAccessBanner() {
  return (
    <Link
      href="/sign-up"
      className="group flex items-center justify-center gap-2.5 border-b border-line px-4 py-2.5 text-center text-[13px] text-fg/70 transition-colors hover:text-fg"
    >
      <span aria-hidden className="spectrum-dot size-1.5 shrink-0 rounded-full" />
      <span>
        <span className="font-medium text-fg">Early access.</span>{" "}
        Get $5 in free credits to try Varis.{" "}
        <span className="font-medium whitespace-nowrap text-fg">
          Get started
          <span
            aria-hidden
            className="ml-1 inline-block transition-transform duration-200 group-hover:translate-x-0.5"
          >
            →
          </span>
        </span>
      </span>
    </Link>
  );
}
