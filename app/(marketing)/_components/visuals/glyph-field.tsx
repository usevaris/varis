"use client";

import { BleedCard } from "../bleed-card";
import { GlyphCanvas } from "./glyph-canvas";

// The hero's visual: the glyph field (glyph-canvas.tsx) in a 5:3 card, with
// a hidden picture that surfaces in marks under the pointer.

/** The hidden picture: dark areas draw dense marks. 5:3 to match the card. */
const IMAGE = "/hero/reveal-placeholder.svg";

/**
 * Section 01's visual. A 5:3 card, stopping at the sources margin's line so
 * the section's sources stay clear. Pointer and touch both move the planet.
 */
export function GlyphField() {
  return (
    <BleedCard right="to-line" className="overflow-hidden p-0!">
      <div className="relative aspect-[5/3] touch-pan-y">
        <GlyphCanvas image={IMAGE} />
      </div>
    </BleedCard>
  );
}
