import type { CSSProperties } from "react";
import { getLogo } from "@/lib/brand";

/**
 * A desktop notification from Varis on the provider's screen: Sentinel Labs
 * learning that the hero's agent just paid for a security review.
 */
export function SaleNotification({
  service,
  body,
  time = "now",
  className = "",
  style,
}: {
  service: string;
  body: string;
  time?: string;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <div
      aria-hidden
      style={style}
      className={`glass flex w-[340px] max-w-full items-start gap-3 rounded-[22px] p-3.5 ${className}`}
    >
      <AppIcon />
      <div className="min-w-0 flex-1 leading-snug">
        <p className="flex items-baseline justify-between gap-2">
          <span className="truncate text-[13px] font-semibold">
            New sale: <span className="font-mono text-[12.5px]">{service}</span>
          </span>
          <span className="shrink-0 text-[11.5px] text-fg/45">{time}</span>
        </p>
        <p className="mt-0.5 truncate text-[13px] text-fg/70">{body}</p>
      </div>
    </div>
  );
}

/** Varis's app icon: the wordmark on a white tile. */
export function AppIcon({ size = 38 }: { size?: number }) {
  return (
    <span
      style={{ width: size, height: size }}
      className="flex shrink-0 items-center justify-center overflow-hidden rounded-[10px] bg-white shadow-[inset_0_0_0_0.5px_rgb(0_0_0/0.12),0_1px_2px_rgb(0_0_0/0.1)] [&>span]:text-[11px]! [&>span]:text-[#1d1d1f]!"
    >
      {getLogo("sm")}
    </span>
  );
}
