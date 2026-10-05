"use client";

export interface SegmentedControlOption<T extends string> {
  value: T;
  label: string;
  icon?: React.ReactNode;
}

export interface SegmentedControlProps<T extends string> {
  options: SegmentedControlOption<T>[];
  value: T;
  onChange: (value: T) => void;
  size?: "sm" | "md";
  className?: string;
}

// An icon sits on the left, so an option with one takes less padding there
// to look centred. A text-only option is padded evenly.
const SIZE_STYLES = {
  sm: { base: "text-[11px] py-1", icon: "pl-2 pr-3", text: "px-3" },
  md: { base: "text-xs py-1.5", icon: "pl-3 pr-4", text: "px-4" },
};

/**
 * iOS-style segmented control: a sliding pill behind whichever option is
 * selected. Generic over the option values so it can stand in for any small
 * closed choice (required/optional today, maybe others later) rather than a
 * one-off toggle.
 */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  size = "sm",
  className,
}: SegmentedControlProps<T>) {
  const selectedIndex = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );

  return (
    <div
      className={`inline-flex shrink-0 rounded-full bg-fg/8 p-0.5 ${
        className ?? ""
      }`}
    >
      {
        /* Every option is as wide as the widest: an auto-sized grid gives
          1fr columns the largest content width. The pill is 1/n wide, so
          options must be equal for it to land under each one. */
      }
      <div className="relative inline-grid auto-cols-fr grid-flow-col">
        <div
          aria-hidden
          className="absolute inset-y-0 rounded-full bg-bg shadow-sm transition-transform duration-200 ease-out"
          style={{
            width: `${100 / options.length}%`,
            transform: `translateX(${selectedIndex * 100}%)`,
          }}
        />
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={option.value === value}
            onClick={() => onChange(option.value)}
            className={`relative z-10 flex gap-2 items-center justify-center whitespace-nowrap rounded-full font-medium transition-colors ${
              SIZE_STYLES[size].base
            } ${
              option.icon ? SIZE_STYLES[size].icon : SIZE_STYLES[size].text
            } ${
              option.value === value ? "text-fg" : "text-fg/50 hover:text-fg/80"
            }`}
          >
            {option.icon && option.icon}
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}
