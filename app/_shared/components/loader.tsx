// The brand loader (.brand/08-motion/loader.svg): the mark's two chevrons
// ease apart and lock again on a 1.2s loop, a still mark under reduced
// motion. The brand file is orange; this one takes currentColor, so it
// stays visible on an orange button. The motion lives in globals.css
// (.clasp-loader).

// The forward chevron, then its twin turned 180°.
const CHEVRONS = [
  "M5.947 9.616L0 15.563L3.668 19.231L13.284 9.616L3.668 0L0 3.668Z",
  "M18.053 14.384L24 8.437L20.332 4.769L10.716 14.384L20.332 24L24 20.332Z",
];

export function Loader({ className = "size-4" }: { className?: string }) {
  return (
    // Padded past the mark's 24 units, so the chevrons stay in view as
    // they part.
    <svg
      viewBox="-3 -3 30 30"
      fill="currentColor"
      role="img"
      aria-label="Loading"
      className={`clasp-loader shrink-0 ${className}`}
    >
      {CHEVRONS.map((d) => <path key={d} d={d} />)}
    </svg>
  );
}
