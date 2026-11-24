/**
 * The brand's supergraphic: the Varis mark, much larger than the space it
 * sits in, cropped by the edge of its container (.brand/05-graphics,
 * crop-on-graphite). Place it absolutely inside a container with
 * `overflow: hidden` and push it partly out of frame with className.
 * Decorative only.
 */
export function MarkCrop({ className = "" }: { className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 100 100"
      className={`pointer-events-none absolute ${className}`}
    >
      {/* The mark's two chevrons, from .brand/01-logo/mark. */}
      <path
        d="M24.781 40.065L0 64.846L15.284 80.13L55.35 40.065L15.284 0L0 15.284ZM75.219 59.935L100 35.154L84.716 19.87L44.65 59.935L84.716 100L100 84.716Z"
        style={{ fill: "var(--brand)" }}
      />
    </svg>
  );
}
