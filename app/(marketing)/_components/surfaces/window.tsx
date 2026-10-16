import type { ReactNode } from "react";

/**
 * A desktop app window: glass body, a title bar with the three traffic
 * lights, and whatever the app shows. Purely a picture: nothing in it is
 * interactive, so it is hidden from assistive technology and described by
 * `label` instead.
 */
export function AppWindow({
  title,
  label,
  className = "",
  bodyClassName = "",
  terminal = false,
  children,
}: {
  title?: ReactNode;
  /** What the picture shows, for screen readers. */
  label: string;
  className?: string;
  bodyClassName?: string;
  /** A dark Terminal window instead of a light app window. */
  terminal?: boolean;
  children: ReactNode;
}) {
  return (
    <figure
      role="img"
      aria-label={label}
      className={`${terminal ? "window terminal" : "window"} flex flex-col ${className}`}
    >
      <div
        aria-hidden
        className={`relative flex h-10 shrink-0 items-center px-4 ${terminal ? "" : "window-rule"}`}
      >
        <TrafficLights />
        {title && (
          <span
            className={`absolute inset-x-24 truncate text-center text-[13px] font-medium ${terminal ? "text-white/55" : "text-fg/60"}`}
          >
            {title}
          </span>
        )}
      </div>
      <div aria-hidden className={`min-h-0 flex-1 ${bodyClassName}`}>
        {children}
      </div>
    </figure>
  );
}

export function TrafficLights() {
  return (
    <span className="flex gap-2">
      <span className="traffic-light bg-[#ff5f57]" />
      <span className="traffic-light bg-[#febc2e]" />
      <span className="traffic-light bg-[#28c840]" />
    </span>
  );
}
