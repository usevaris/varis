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

const SIZE_STYLES = {
  sm: "text-[11px] pl-2 pr-3 py-1",
  md: "text-xs pl-3 pr-4 py-1.5",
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
      <div className="relative flex">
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
            onClick={() => onChange(option.value)}
            className={`relative z-10 flex-1 flex gap-2 items-center whitespace-nowrap rounded-full font-medium transition-colors ${
              SIZE_STYLES[size]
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
