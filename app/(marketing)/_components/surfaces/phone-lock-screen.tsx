import type { CSSProperties } from "react";

/**
 * Sam Porter's phone at Sentinel Labs, a desk away from the hero's laptop:
 * the provider's side of the same moment. Varis has no app, so the news
 * arrives the way it can, as an email. The lock screen reads 2:40 PM on
 * Saturday, October 17, when the review in the transactions tile settled.
 *
 * In the system font, as a phone is, not the website's Ubuntu.
 */
export function PhoneLockScreen({
  className = "",
  notificationStyle,
}: {
  className?: string;
  /** The notification's arrival delay, as a --seq custom property. */
  notificationStyle?: CSSProperties;
}) {
  return (
    <div
      aria-hidden
      className={`rounded-[48px] bg-[#0d0d0f] p-[7px] shadow-[inset_0_0_0_1px_rgb(255_255_255/0.12),0_0_0_1px_rgb(0_0_0/0.5),0_30px_60px_-20px_rgb(0_0_0/0.55)] ${className}`}
    >
      <div className="client-ui relative h-full overflow-hidden rounded-[41px] bg-[radial-gradient(120%_70%_at_30%_10%,#3b4ccf_0%,transparent_60%),radial-gradient(90%_60%_at_90%_80%,#8a3fd1_0%,transparent_60%),linear-gradient(180deg,#141a4a,#2a1450)] text-white">
        {/* The Dynamic Island. */}
        <span className="absolute top-[11px] left-1/2 h-[26px] w-[86px] -translate-x-1/2 rounded-full bg-black" />

        <p className="mt-[64px] text-center text-[15px] font-semibold text-white/85">
          Saturday, October 17
        </p>
        <p className="mt-0.5 text-center text-[76px] leading-none font-semibold tracking-[-0.03em] text-white/95">
          2:40
        </p>

        <div
          className="seq-drop mx-2.5 mt-7 flex gap-2.5 rounded-[22px] bg-white/[0.18] p-3 shadow-[inset_0_0.5px_0_rgb(255_255_255/0.35)] backdrop-blur-xl"
          style={notificationStyle}
        >
          <GmailIcon />
          <div className="min-w-0 flex-1 leading-[1.25]">
            <p className="flex items-baseline justify-between gap-2">
              <span className="text-[14px] font-semibold">Varis</span>
              <span className="shrink-0 text-[12px] text-white/60">now</span>
            </p>
            <p className="text-[13.5px] font-medium text-white/95">
              New sale: an agent used security-review and paid $0.40
            </p>
            <p className="mt-0.5 truncate text-[13.5px] text-white/65">
              See the call in your Varis dashboard.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Gmail's app icon: the M on a white tile, as it shows in a notification. */
function GmailIcon() {
  return (
    <span className="flex size-[38px] shrink-0 items-center justify-center rounded-[9px] bg-white">
      <svg viewBox="0 0 48 48" className="size-[26px]">
        <path fill="#4caf50" d="M45 16.2l-5 2.75-5 4.75V40h7c1.657 0 3-1.343 3-3V16.2z" />
        <path fill="#1e88e5" d="M3 16.2l3.614 1.71L13 23.7V40H6c-1.657 0-3-1.343-3-3V16.2z" />
        <polygon fill="#e53935" points="35,11.2 24,19.45 13,11.2 12,17 13,23.7 24,31.95 35,23.7 36,17" />
        <path fill="#c62828" d="M3 12.298V16.2l10 7.5V11.2L9.876 8.859A4.298 4.298 0 0 0 7.298 8C4.924 8 3 9.924 3 12.298z" />
        <path fill="#fbc02d" d="M45 12.298V16.2l-10 7.5V11.2l3.124-2.341A4.298 4.298 0 0 1 40.702 8C43.076 8 45 9.924 45 12.298z" />
      </svg>
    </span>
  );
}
