// The brand loader (.brand/08-motion/loader.svg): the mark's three lanes
// pulsing top to bottom on a 1.2s loop, a static mark under reduced motion.
// The brand file is orange; this one takes currentColor, so it stays
// visible on an orange button. The pulse lives in globals.css
// (.lane-loader).

const LANES = [
  "M17.325 12.8L24 12.8L24 9.6L18.651 9.6L10.651 1.6L0 1.6L0 4.8L9.325 4.8Z",
  "M24 17.6L24 14.4L16.663 14.4L8.663 6.4L0 6.4L0 9.6L7.337 9.6L15.337 17.6Z",
  "M24 22.4L24 19.2L14.675 19.2L6.675 11.2L0 11.2L0 14.4L5.349 14.4L13.349 22.4Z",
];

// Each lane starts a beat after the one above it.
const STAGGER_MS = 130;

export function Loader({ className = "size-4" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      role="img"
      aria-label="Loading"
      className={`lane-loader shrink-0 ${className}`}
    >
      {LANES.map((d, i) => (
        <path key={d} d={d} style={{ animationDelay: `${i * STAGGER_MS}ms` }} />
      ))}
    </svg>
  );
}
