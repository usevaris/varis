"use client";

import { Bot, CircleCheck, GitBranch, LoaderCircle } from "lucide-react";
import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import { getLogo } from "@/lib/brand";
import { BleedCard } from "../bleed-card";
import { useFirstReveal } from "../use-first-reveal";

// Section 03's visual: a grid drawn in glyphs. Every line of a 75 by 45
// grid is made of short marks, two to a square, that lie along the line. A
// wave runs along each line, across on the horizontal lines and down on the
// vertical ones, and as it passes the marks tilt one way, then the other,
// and settle back, so direction flows along every line. Each line's wave is
// offset and slowly warped, so the grid shimmers rather than pulsing in
// step.
//
// The grid has three columns, for the three parties in a sale: the creator,
// Varis, and the agents. Nothing divides them; each column's marks keep its
// grid colour, blending quickly into the next column's at each boundary.
// The pointer is a small planet: the lines bend into a tight well around
// it, the marks near it point in, and every mark springs back as it
// passes. The grid runs on past the card's edges, so a pull near an edge
// never shows the grid's end.
//
// At its foot, each column tells its party's part in an update: the
// creator pushes to main; Varis holds the signed new version; the agent,
// holding a licence, updates and lands on the latest. The grid dims towards
// the card's foot in one smooth vignette, so the labels stand on near-open
// page. The labels take no pointer events, so the pointer still reaches the
// grid beneath. Every name, key, and date is an example.

/**
 * Squares across and down: 75 by 45, the card's 5:3, in three columns of
 * 25.
 */
const ACROSS = 75;
const DOWN = 45;
/** The three columns, each this many squares wide. */
const COLUMN = ACROSS / 3;

/** Marks per square, along each line. */
const MARKS_PER_SQUARE = 2;
/** A mark's length, as a share of the gap between marks. */
const MARK_LENGTH = 0.8;

/**
 * Each column's colour, as RGB, and its marks' opacity before the wave
 * lifts it: the creator in the light graphite of the "Share of skills" key
 * in section 02's chart, Varis in the brand orange, the agents in graphite.
 */
const PARTIES = [
  { rgb: [168, 165, 158], opacity: 0.42 }, // creator: graphite-300
  { rgb: [255, 91, 20], opacity: 0.34 }, // Varis: brand orange
  { rgb: [55, 53, 47], opacity: 0.3 }, // agents: graphite-700
];

/**
 * The blend between two columns: how far either side of a boundary, in
 * squares, the colours mix, and in how many steps. Smooth, but over only a
 * few squares, so the three columns stay distinct.
 */
const BLEND_REACH = 2.5;
const BLEND_STEPS = 8;

/**
 * Every colour a mark can take, as RGB and opacity: the three columns' own,
 * then each boundary's in-between steps, creator to Varis and Varis to
 * agents. Worked out once, so a frame only looks a mark's colour up.
 */
const PALETTE = [
  ...PARTIES,
  ...[0, 1].flatMap((boundary) =>
    Array.from({ length: BLEND_STEPS }, (_, step) => {
      const k = (step + 1) / (BLEND_STEPS + 1);
      const from = PARTIES[boundary];
      const to = PARTIES[boundary + 1];
      return {
        rgb: from.rgb.map((c, i) => Math.round(c + (to.rgb[i] - c) * k)),
        opacity: from.opacity + (to.opacity - from.opacity) * k,
      };
    }),
  ),
].map(({ rgb, opacity }) => ({ rgb: rgb.join(", "), opacity }));

// The flow along each line.
const WAVE_SPEED = 1.5; // how fast the wave runs along its line
const WAVE_LENGTH = 0.85; // radians of phase per square: lower is longer
const TILT = 0.78; // the most a mark tilts off its line, in radians (about 45 degrees)
const LIFT = 0.45; // how much the wave lifts a mark's opacity, 0 to 1

/** The planet's reach, in CSS pixels, and how hard it pulls, 0 to 1. */
const MASS = 90;
const PULL = 0.6;
/** How far marks near the planet stretch towards it, as extra length. */
const STRETCH = 1.2;
/** How much brighter marks near the planet are, added to opacity. */
const GLOW = 0.35;

// Each mark's spring, and how the planet follows the pointer.
const STIFFNESS = 0.09;
const DAMPING = 0.8;
const FOLLOW = 0.3;
const PRESENCE = 0.1;

/** Opacity steps per colour: each frame strokes one path per step. */
const STEPS = 8;

// The example update the labels tell.
const SKILL_KEY = "var_skl_ed5Trxgsrw32qYR";
const LICENCE_KEY = "var_lcns_xCb03eYwrh9vfddx";
const AUTHOR = "Gxtn Ojeh";
const PREVIOUS = { version: "1.0.323", date: "2026.08.09" };
const LATEST = { version: "1.0.324", date: "2026.11.23" };
/** How long the agent spends updating before it lands on the latest, in ms. */
const FETCH_MS = 3500;

/**
 * The vignette under the labels: one smooth gradient across the card's full
 * width, dimming the grid towards its foot. It starts FADE_ABOVE above the
 * tallest label (each is marked data-label) and reaches its quietest
 * FADE_INTO inside that label's top, both in CSS pixels, where the grid is
 * drawn at FADE_FLOOR of its strength, so the words stand on near-open
 * page. No shapes or cut-outs: the grid just gets quieter towards the foot.
 */
const FADE_ABOVE = 70;
const FADE_INTO = 14;
const FADE_FLOOR = 0.04;

/**
 * A 5:3 card, stopping at the sources margin's line so the section's
 * sources stay clear. Pointer and touch both move the planet.
 */
export function CompensationGrid() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useGlyphGrid(canvasRef);
  return (
    <BleedCard right="to-line" className="overflow-hidden p-0!">
      <div className="relative aspect-[5/3] touch-pan-y">
        <canvas
          ref={canvasRef}
          aria-hidden
          className="pointer-events-none absolute inset-0 size-full"
        />
        <Labels />
      </div>
    </BleedCard>
  );
}

/**
 * The columns' labels, at each column's foot: its party's part in the
 * update. The agent's starts out updating and lands on the latest FETCH_MS
 * after the card first comes into view. Under reduced motion its spinner
 * holds still. Each is marked data-label, so the grid's vignette knows
 * where they start.
 */
function Labels() {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useFirstReveal(ref);
  const [updated, setUpdated] = useState(false);

  useEffect(() => {
    if (!seen) return;
    const timer = window.setTimeout(() => setUpdated(true), FETCH_MS);
    return () => window.clearTimeout(timer);
  }, [seen]);

  return (
    <div
      ref={ref}
      className="pointer-events-none absolute inset-0 grid grid-cols-3 text-[9.5px] leading-[1.55] @2xl:text-[11px]"
    >
      <Column icon={<GitBranch />}>
        <code className="text-fg">git push origin main</code>
      </Column>
      <Column icon={getLogo("sm", { scheme: "light", form: "mark-graphite" })}>
        <code className="block break-all text-fg @2xl:break-normal">{SKILL_KEY}</code>
        <Stamp {...LATEST} state="Latest" />
      </Column>
      <Column icon={<Bot />}>
        <code className="block break-all text-fg @2xl:break-normal">{LICENCE_KEY}</code>
        {updated ? (
          <Stamp
            {...LATEST}
            via
            live
            mark={
              <CircleCheck aria-label="Latest" className="inline size-[1.1em] -translate-y-px text-success" />
            }
          />
        ) : (
          <Stamp
            {...PREVIOUS}
            via
            live
            state={
              <>
                <LoaderCircle
                  aria-hidden
                  className="mr-1 inline size-[1.1em] -translate-y-px motion-safe:animate-spin"
                />
                Updating
              </>
            }
          />
        )}
      </Column>
    </div>
  );
}

/**
 * One column's label, at its foot, inset from the column's left edge. The
 * icon names the party: git for the creator, the Varis mark, a bot for the
 * agent.
 */
function Column({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-col items-start justify-end p-2.5 @2xl:p-4">
      <div data-label className="max-w-full">
        <span aria-hidden className="mb-1.5 block size-3.5 text-fg/70 @2xl:size-4 [&>img]:size-full [&>img]:opacity-70 [&>svg]:size-full">
          {icon}
        </span>
        {children}
      </div>
    </div>
  );
}

/**
 * A version's lines: the author (credited "via Varis" on the agent's
 * side), the date, and the version, followed by its state in brackets, or
 * by a bare mark. A `live` one is announced to screen readers when it
 * changes.
 */
function Stamp({
  version,
  date,
  via = false,
  live = false,
  state,
  mark,
}: {
  version: string;
  date: string;
  via?: boolean;
  live?: boolean;
  state?: ReactNode;
  mark?: ReactNode;
}) {
  return (
    <code role={live ? "status" : undefined} className="mt-1 block text-muted">
      <span className="block">
        ©{AUTHOR}
        {via && " via Varis"}
      </span>
      <span className="block">{date}</span>
      <span className="block">
        {version}
        {state && <> ({state})</>}
        {mark && <> {mark}</>}
      </span>
    </code>
  );
}

/**
 * Draws the grid, every frame while it's on screen and the tab is visible,
 * and moves the planet with the pointer over the canvas's parent. Under
 * reduced motion it draws one still frame, redrawn only when the pointer
 * moves, with no springs or easing.
 */
function useGlyphGrid(canvasRef: RefObject<HTMLCanvasElement | null>) {
  useEffect(() => {
    const canvas = canvasRef.current;
    const surface = canvas?.parentElement;
    const context = canvas?.getContext("2d");
    if (!canvas || !surface || !context) return;

    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const pointer = {
      target: { x: 0, y: 0 },
      drawn: { x: 0, y: 0 },
      inside: 0,
      presence: 0,
    };

    let width = 0;
    let height = 0;
    let dpr = 1;
    /** The gap between grid lines, in CSS pixels. */
    let square = 0;

    // Every mark, as parallel arrays: where it sits, which way its line
    // runs (0 across, 1 down), how far along its line it is (in squares),
    // which line it's on, its colour (an index into PALETTE), and its
    // spring.
    let count = 0;
    let homeX = new Float32Array(0);
    let homeY = new Float32Array(0);
    let axis = new Uint8Array(0);
    let along = new Float32Array(0);
    let line = new Int16Array(0);
    let colour = new Uint8Array(0);
    let offsetX = new Float32Array(0);
    let offsetY = new Float32Array(0);
    let speedX = new Float32Array(0);
    let speedY = new Float32Array(0);

    /**
     * A grid position's colour, as an index into PALETTE: its column's own,
     * or, within BLEND_REACH of a boundary, a step of the blend between the
     * two columns, eased so it's quick through the middle and soft at the
     * ends.
     */
    const colourAt = (squaresAcross: number) => {
      for (let boundary = 0; boundary < 2; boundary++) {
        const at = (boundary + 1) * COLUMN;
        const offset = squaresAcross - at;
        if (Math.abs(offset) < BLEND_REACH) {
          const k = (offset + BLEND_REACH) / (2 * BLEND_REACH);
          const eased = k * k * (3 - 2 * k);
          const step = Math.round(eased * (BLEND_STEPS + 1));
          if (step <= 0) return boundary;
          if (step >= BLEND_STEPS + 1) return boundary + 1;
          return PARTIES.length + boundary * BLEND_STEPS + step - 1;
        }
      }
      return Math.min(2, Math.max(0, Math.floor(squaresAcross / COLUMN)));
    };

    /** Where the tallest label starts, in CSS pixels from the canvas's top. */
    let labelsTop = Infinity;

    /** Finds where the tallest label starts, for the vignette. */
    function measureLabels() {
      const box = canvas!.getBoundingClientRect();
      labelsTop = Infinity;
      surface!.querySelectorAll("[data-label]").forEach((element) => {
        labelsTop = Math.min(labelsTop, element.getBoundingClientRect().top - box.top);
      });
    }

    /**
     * How much of a mark at height y to draw: full above the vignette,
     * easing down to FADE_FLOOR by FADE_INTO inside the tallest label.
     */
    function vignetteAt(y: number) {
      if (labelsTop === Infinity) return 1;
      const start = labelsTop - FADE_ABOVE;
      const end = labelsTop + FADE_INTO;
      const k = Math.min(Math.max((y - start) / (end - start), 0), 1);
      const eased = k * k * (3 - 2 * k);
      return 1 - eased * (1 - FADE_FLOOR);
    }

    function layout() {
      const box = surface!.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = box.width;
      height = box.height;
      canvas!.width = Math.round(width * dpr);
      canvas!.height = Math.round(height * dpr);
      square = width / ACROSS;
      // Unlaid out, such as while a navigation swaps the page, the card can
      // measure zero. Then `extra` below is Infinity and the loops never end,
      // filling memory until the tab crashes. Draw nothing until it has a size.
      if (!(square > 0) || !(height > 0)) {
        count = 0;
        return;
      }

      // Past the card's edges, far enough that the pull never shows the
      // grid's end: the pull moves a mark at most about 27% of MASS.
      const extra = Math.ceil((MASS * 0.45) / square);
      const xs: number[] = [];
      const ys: number[] = [];
      const axes: number[] = [];
      const alongs: number[] = [];
      const lines: number[] = [];
      const colours: number[] = [];

      // The horizontal lines, marks spaced along x.
      for (let row = -extra; row <= DOWN + extra; row++) {
        for (let k = -extra * MARKS_PER_SQUARE; k < (ACROSS + extra) * MARKS_PER_SQUARE; k++) {
          const position = (k + 0.5) / MARKS_PER_SQUARE;
          xs.push(position * square);
          ys.push(row * square);
          axes.push(0);
          alongs.push(position);
          lines.push(row);
          colours.push(colourAt(position));
        }
      }
      // The vertical lines, marks spaced along y. A line on a column's
      // boundary belongs to the column on its right.
      for (let column = -extra; column <= ACROSS + extra; column++) {
        for (let k = -extra * MARKS_PER_SQUARE; k < (DOWN + extra) * MARKS_PER_SQUARE; k++) {
          const position = (k + 0.5) / MARKS_PER_SQUARE;
          xs.push(column * square);
          ys.push(position * square);
          axes.push(1);
          alongs.push(position);
          // Offset so no vertical line shares a horizontal line's number.
          lines.push(column + 500);
          colours.push(colourAt(column));
        }
      }

      count = xs.length;
      homeX = Float32Array.from(xs);
      homeY = Float32Array.from(ys);
      axis = Uint8Array.from(axes);
      along = Float32Array.from(alongs);
      line = Int16Array.from(lines);
      colour = Uint8Array.from(colours);
      offsetX = new Float32Array(count);
      offsetY = new Float32Array(count);
      speedX = new Float32Array(count);
      speedY = new Float32Array(count);
      measureLabels();
      redraw();
    }

    function draw(t: number, springs: boolean) {
      // The labels are read afresh each frame, so the vignette follows them
      // through any re-render or change of size. Three reads, and nothing in
      // this loop changes layout, so it stays cheap.
      measureLabels();
      context!.setTransform(dpr, 0, 0, dpr, 0, 0);
      context!.clearRect(0, 0, width, height);
      context!.lineWidth = 1 / dpr < 0.75 ? 0.75 : 1;

      const paths = PALETTE.map(() => Array.from({ length: STEPS }, () => new Path2D()));
      const half = ((square / MARKS_PER_SQUARE) * MARK_LENGTH) / 2;
      const mass2 = MASS * MASS;
      const pulling = pointer.presence > 0.001;
      const px = pointer.drawn.x;
      const py = pointer.drawn.y;

      for (let i = 0; i < count; i++) {
        // The pull, and each mark's spring towards it.
        let targetX = 0;
        let targetY = 0;
        if (pulling) {
          const dx = px - homeX[i];
          const dy = py - homeY[i];
          const d2 = dx * dx + dy * dy;
          if (d2 < mass2 * 6) {
            const share = PULL * pointer.presence * Math.exp(-d2 / mass2);
            targetX = dx * share;
            targetY = dy * share;
          }
        }
        // A settled mark out of the planet's reach has nothing to move.
        const settled =
          targetX === 0 &&
          targetY === 0 &&
          Math.abs(offsetX[i]) + Math.abs(offsetY[i]) + Math.abs(speedX[i]) + Math.abs(speedY[i]) < 0.01;
        if (settled) {
          offsetX[i] = 0;
          offsetY[i] = 0;
          speedX[i] = 0;
          speedY[i] = 0;
        } else if (springs) {
          speedX[i] = (speedX[i] + (targetX - offsetX[i]) * STIFFNESS) * DAMPING;
          speedY[i] = (speedY[i] + (targetY - offsetY[i]) * STIFFNESS) * DAMPING;
          offsetX[i] += speedX[i];
          offsetY[i] += speedY[i];
        } else {
          offsetX[i] = targetX;
          offsetY[i] = targetY;
        }
        const x = homeX[i] + offsetX[i];
        const y = homeY[i] + offsetY[i];
        if (x < -half || x > width + half || y < -half || y > height + half) continue;

        // The wave along this mark's line: it runs along the line, offset
        // per line and slowly warped, and tilts the mark off its line.
        const n = line[i];
        const phase =
          along[i] * WAVE_LENGTH -
          t * WAVE_SPEED +
          n * 0.37 +
          Math.sin(along[i] * 0.11 + n * 0.23 + t * 0.35) * 2.2;
        const wave = Math.sin(phase);
        // How strongly the wave runs here, drifting, so some stretches of a
        // line flow hard while others rest.
        const swell = 0.45 + 0.55 * Math.sin(along[i] * 0.07 - n * 0.19 + t * 0.22) ** 2;
        let angle = (axis[i] === 0 ? 0 : Math.PI / 2) + wave * TILT * swell;
        let alpha = PALETTE[colour[i]].opacity * (1 - LIFT + LIFT * Math.abs(wave) * swell);
        let length = half;

        // Near the planet: point into it, stretch, and brighten.
        if (pulling) {
          const dx = px - x;
          const dy = py - y;
          const near = pointer.presence * Math.exp(-(dx * dx + dy * dy) / (mass2 * 0.35));
          if (near > 0.002) {
            // Marks have no head, so turn the shorter way, modulo half a turn.
            let turn = Math.atan2(dy, dx) - angle;
            turn = Math.atan2(Math.sin(2 * turn), Math.cos(2 * turn)) / 2;
            angle += turn * near;
            length *= 1 + near * STRETCH;
            alpha += near * GLOW;
          }
        }

        alpha *= vignetteAt(y);
        if (alpha < 0.02) continue;
        const ux = Math.cos(angle) * length;
        const uy = Math.sin(angle) * length;
        const step = Math.min(STEPS - 1, Math.floor(Math.min(alpha, 1) * STEPS));
        const path = paths[colour[i]][step];
        path.moveTo(x - ux, y - uy);
        path.lineTo(x + ux, y + uy);
      }

      paths.forEach((steps, p) =>
        steps.forEach((path, step) => {
          context!.strokeStyle = `rgba(${PALETTE[p].rgb}, ${((step + 0.5) / STEPS).toFixed(3)})`;
          context!.stroke(path);
        }),
      );
    }

    let clock = 0;
    let frame = 0;
    let visible = false;
    let last = performance.now();

    function tick(now: number) {
      clock += (now - last) / 1000;
      last = now;
      pointer.drawn.x += (pointer.target.x - pointer.drawn.x) * FOLLOW;
      pointer.drawn.y += (pointer.target.y - pointer.drawn.y) * FOLLOW;
      pointer.presence += (pointer.inside - pointer.presence) * PRESENCE;
      draw(clock, true);
      frame = requestAnimationFrame(tick);
    }

    function start() {
      if (still || frame || !visible || document.hidden) return;
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }

    function stop() {
      cancelAnimationFrame(frame);
      frame = 0;
    }

    function redraw() {
      if (still) {
        pointer.drawn = { ...pointer.target };
        pointer.presence = pointer.inside;
        draw(0, false);
      } else if (!frame) {
        draw(clock, false);
      }
    }

    function move(event: PointerEvent) {
      const box = canvas!.getBoundingClientRect();
      pointer.target = { x: event.clientX - box.left, y: event.clientY - box.top };
      // Entering: start drawn at the pointer, so nothing sweeps in from a corner.
      if (pointer.inside === 0 && pointer.presence < 0.01) pointer.drawn = { ...pointer.target };
      pointer.inside = 1;
      redraw();
    }

    function leave() {
      pointer.inside = 0;
      redraw();
    }

    surface.addEventListener("pointermove", move);
    surface.addEventListener("pointerdown", move);
    surface.addEventListener("pointerleave", leave);
    const resizer = new ResizeObserver(layout);
    resizer.observe(surface);
    layout();

    const onVisibility = () => (document.hidden ? stop() : start());
    const watcher = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) start();
      else stop();
    });
    watcher.observe(surface);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      stop();
      surface.removeEventListener("pointermove", move);
      surface.removeEventListener("pointerdown", move);
      surface.removeEventListener("pointerleave", leave);
      resizer.disconnect();
      watcher.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [canvasRef]);
}
