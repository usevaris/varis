"use client";

import { type CSSProperties, type RefObject, useEffect, useRef } from "react";

// A field of tiny marks on a fine grid, in the brand's orange, drawn on a
// canvas. Each mark is a short dash, bar, or diagonal, its angle and
// strength taken from a slowly drifting flow field. Where the field is calm
// the marks fall back to faint horizontal dashes, so the whole reads as
// ruled lines; where it runs strong they swing into diagonal and vertical
// streams. A slow breeze sways the fabric at rest.
//
// The field is a fabric, and the pointer a planet moving through it. Marks
// within the planet's reach are pulled towards it, harder the closer they
// are, so the ruled rows bend into a well around it. Near the centre the
// marks turn to point into it and stretch, and the fabric thickens,
// brightens, and takes on a hidden picture's density, if there is one.
// Every mark sits on its own spring, so the fabric lags the planet a
// little, sways as it settles, and relaxes flat again when it leaves.
//
// GlyphCanvas fills its parent, which must be positioned, and follows the
// pointer over that parent. It takes no pointer events itself, so whatever
// sits on top of it, such as a form, works as usual. Used by the hero
// (glyph-field.tsx) and the creator card (page.tsx).

/** One mark per cell, in CSS pixels. */
const CELL_WIDTH = 4.5;
const CELL_HEIGHT = 6.5;

/**
 * The flow field's scale, in field units across the card's width and
 * height, so the pattern looks the same at any size.
 */
const FIELD_WIDTH = 34;
const FIELD_HEIGHT = 20;

/** The drift's speed: lower is gentler. */
const SPEED = 0.6;

/**
 * The breeze: how far, in CSS pixels, a slow wave sways the fabric at rest,
 * across and down. Enough for the ruled rows to visibly undulate, never
 * enough to read as anything but cloth moving. It feeds the same springs as
 * the planet, so the two blend.
 */
const SWAY_ACROSS = 2.4;
const SWAY_DOWN = 1.8;

/**
 * The planet's size by default, in CSS pixels: how far its pull reaches.
 * The bigger it is, the more of the fabric it bends.
 */
const MASS = 240;

/**
 * How hard it pulls: the share of its distance to the planet a mark at the
 * centre is drawn in, 0 to 1, falling away with distance.
 */
const PULL = 0.62;

/**
 * How far the fabric runs past each edge, as a share of the planet's size.
 * The pull moves a mark at most about 27% of it, plus a little spring
 * overshoot, so this keeps the fabric's edge out of sight: the canvas is a
 * window onto a sheet that runs on past it.
 */
const BEYOND = 0.45;

/** The core: marks closer than this, in CSS pixels, fade into the planet. */
const CORE = 9;

/**
 * How close to the planet, 0 to 1, marks stop snapping to four directions
 * and point straight into it.
 */
const FREE_FROM = 0.2;

/** How far marks near the planet stretch towards it, as extra length. */
const STRETCH = 1.4;

/** How much brighter marks near the planet are, added to opacity. */
const GLOW = 0.26;

// Each mark's spring: how firmly it's drawn to where the breeze and the
// pull put it, and how much of its speed it keeps each frame. Softer and
// less damped sways more; firmer and more damped follows more tightly.
const STIFFNESS = 0.085;
const DAMPING = 0.8;

/** How quickly the drawn planet catches the real pointer, per frame, 0 to 1. */
const FOLLOW = 0.3;
/** How quickly the planet's pull fades in and out, per frame. */
const PRESENCE = 0.1;

/** Below this strength a mark is a faint ruled dash. */
const CALM = 0.38;

/** Opacity steps: each frame strokes one path per step. */
const STEPS = 10;

const ORANGE = "255, 91, 20";

/** The four directions a mark can take, as [dx, dy] per unit length. */
const DIRECTIONS: [number, number][] = [
  [1, 0], // -
  [Math.SQRT1_2, -Math.SQRT1_2], // /
  [0, 1], // |
  [Math.SQRT1_2, Math.SQRT1_2], // \
];

type Pointer = {
  /** Where the pointer is, in CSS pixels from the canvas's top left. */
  target: { x: number; y: number };
  /** Where the planet is drawn: easing towards the target each frame. */
  drawn: { x: number; y: number };
  /** Whether it's over the field: 1 over, 0 away. */
  inside: number;
  /** The pull's strength, easing towards `inside`. */
  presence: number;
};

/**
 * The field, filling its positioned parent. `image` is the hidden picture
 * that surfaces under the planet, if any; `mass` the planet's size in CSS
 * pixels; `ink` how strong the marks are. Style the canvas, such as with a mask, through className and
 * style.
 */
export function GlyphCanvas({
  image,
  mass = MASS,
  ink = 1,
  className = "",
  style,
}: {
  image?: string;
  mass?: number;
  /**
   * How strong the marks are, as a multiple of their usual opacity. 1 on a
   * light ground; more on a dark one, where faint orange barely shows.
   */
  ink?: number;
  className?: string;
  style?: CSSProperties;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useField(canvasRef, image, mass, ink);
  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      className={`pointer-events-none absolute inset-0 size-full ${className}`}
      style={style}
    />
  );
}

/**
 * Draws the field, every frame while it's on screen and the tab is
 * visible, and moves the planet with the pointer over the canvas's parent.
 * Under reduced motion it draws one still frame, and redraws only when the
 * pointer moves, with no springs or easing: the well sits on the pointer.
 */
function useField(
  canvasRef: RefObject<HTMLCanvasElement | null>,
  imageSource: string | undefined,
  mass: number,
  ink: number,
) {
  const pointer = useRef<Pointer>({
    target: { x: 0, y: 0 },
    drawn: { x: 0, y: 0 },
    inside: 0,
    presence: 0,
  });
  const redraw = useRef<() => void>(() => {});

  useEffect(() => {
    const canvas = canvasRef.current;
    const surface = canvas?.parentElement;
    const context = canvas?.getContext("2d");
    if (!surface || !canvas || !context) return;
    const beyond = Math.ceil(mass * BEYOND);

    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let width = 0;
    let height = 0;
    // The cell grid, over the card and BEYOND it on every side.
    let columns = 0;
    let rows = 0;
    /** Cells past the card's left and top edges, before the visible ones. */
    let outsideColumns = 0;
    let outsideRows = 0;
    /** The visible cells, over the card itself. */
    let visibleColumns = 0;
    let visibleRows = 0;
    let dpr = 1;
    /** The hidden picture's darkness per cell, 0 to 1, once it has loaded. */
    let picture: Float32Array | null = null;
    // Each mark's offset from its cell and its speed, for the springs.
    let offsetX = new Float32Array(0);
    let offsetY = new Float32Array(0);
    let speedX = new Float32Array(0);
    let speedY = new Float32Array(0);

    const image = imageSource ? new Image() : null;
    if (image && imageSource) {
      image.decoding = "async";
      image.src = imageSource;
    }

    function samplePicture() {
      if (!image || !image.complete || !image.naturalWidth || !columns || !rows) return;
      const sampler = document.createElement("canvas");
      sampler.width = columns;
      sampler.height = rows;
      const sampling = sampler.getContext("2d", { willReadFrequently: true });
      if (!sampling) return;
      // The picture covers the card only. White beyond it, which reads as
      // empty, so the fabric past the edges carries no picture.
      sampling.fillStyle = "#fff";
      sampling.fillRect(0, 0, columns, rows);
      sampling.drawImage(image, outsideColumns, outsideRows, visibleColumns, visibleRows);
      const { data } = sampling.getImageData(0, 0, columns, rows);
      picture = new Float32Array(columns * rows);
      for (let i = 0; i < columns * rows; i++) {
        const luminance =
          (0.2126 * data[i * 4] + 0.7152 * data[i * 4 + 1] + 0.0722 * data[i * 4 + 2]) / 255;
        picture[i] = 1 - luminance;
      }
    }
    function onImageLoad() {
      samplePicture();
      redraw.current();
    }
    image?.addEventListener("load", onImageLoad);

    function resize() {
      const box = surface!.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = box.width;
      height = box.height;
      canvas!.width = Math.round(width * dpr);
      canvas!.height = Math.round(height * dpr);
      // Unlaid out, such as while a navigation swaps the page, the card can
      // measure zero. The flow's coordinates divide by width and height, so
      // every direction would be NaN and draw() would read past DIRECTIONS.
      // No cells means draw() draws nothing until the card has a size.
      if (!(width > 0) || !(height > 0)) {
        columns = 0;
        rows = 0;
        return;
      }
      visibleColumns = Math.floor(width / CELL_WIDTH);
      visibleRows = Math.floor(height / CELL_HEIGHT);
      outsideColumns = Math.ceil(beyond / CELL_WIDTH);
      outsideRows = Math.ceil(beyond / CELL_HEIGHT);
      columns = visibleColumns + outsideColumns * 2;
      rows = visibleRows + outsideRows * 2;
      const cells = columns * rows;
      offsetX = new Float32Array(cells);
      offsetY = new Float32Array(cells);
      speedX = new Float32Array(cells);
      speedY = new Float32Array(cells);
      samplePicture();
      redraw.current();
    }

    /**
     * One frame. `t` is the drift's time; `springs` false sets every mark
     * straight to where the pull puts it.
     */
    function draw(t: number, springs: boolean) {
      const p = pointer.current;
      context!.setTransform(dpr, 0, 0, dpr, 0, 0);
      context!.clearRect(0, 0, width, height);
      context!.lineWidth = 1 / dpr < 0.75 ? 0.75 : 1;

      // Centre the cell grid in the card.
      // Centre the visible cells in the card; the rest run on past its edges.
      const left = (width - visibleColumns * CELL_WIDTH) / 2 - outsideColumns * CELL_WIDTH;
      const top = (height - visibleRows * CELL_HEIGHT) / 2 - outsideRows * CELL_HEIGHT;
      const paths = Array.from({ length: STEPS }, () => new Path2D());
      const mass2 = mass * mass;
      const pulling = p.presence > 0.001;

      for (let row = 0; row < rows; row++) {
        const homeY = top + (row + 0.5) * CELL_HEIGHT;
        // The flow's coordinates follow the card, so the pattern's scale
        // doesn't change with how far the fabric runs past it.
        const v = (homeY / height) * FIELD_HEIGHT;
        for (let column = 0; column < columns; column++) {
          const i = row * columns + column;
          const homeX = left + (column + 0.5) * CELL_WIDTH;
          const u = (homeX / width) * FIELD_WIDTH;

          // The pull: a share of the way to the planet, largest at its
          // centre and fading with distance.
          // The breeze: two slow waves, one rolling across the fabric and
          // one down it, each bent by the other, so the sway travels and
          // folds rather than shuffling in place.
          const swayU = (homeX / width) * FIELD_WIDTH;
          const swayV = (homeY / height) * FIELD_HEIGHT;
          let targetX =
            SWAY_ACROSS * Math.sin(swayV * 0.38 + t * 0.9 + Math.sin(swayU * 0.22 - t * 0.35) * 1.2);
          let targetY =
            SWAY_DOWN * Math.sin(swayU * 0.3 - t * 0.7 + Math.sin(swayV * 0.27 + t * 0.4) * 1.1);
          if (pulling) {
            const dx = p.drawn.x - homeX;
            const dy = p.drawn.y - homeY;
            const d2 = dx * dx + dy * dy;
            if (d2 < mass2 * 6) {
              const share = PULL * p.presence * Math.exp(-d2 / mass2);
              targetX += dx * share;
              targetY += dy * share;
            }
          }

          // The spring: each mark eases towards where the pull puts it,
          // carrying a little speed, so the fabric lags and sways.
          if (springs) {
            speedX[i] = (speedX[i] + (targetX - offsetX[i]) * STIFFNESS) * DAMPING;
            speedY[i] = (speedY[i] + (targetY - offsetY[i]) * STIFFNESS) * DAMPING;
            offsetX[i] += speedX[i];
            offsetY[i] += speedY[i];
          } else {
            offsetX[i] = targetX;
            offsetY[i] = targetY;
            speedX[i] = 0;
            speedY[i] = 0;
          }
          const x = homeX + offsetX[i];
          const y = homeY + offsetY[i];

          // Off the card: the spring above keeps the fabric moving as one,
          // but nothing more is worked out or drawn.
          if (x < -CELL_WIDTH || x > width + CELL_WIDTH) continue;
          if (y < -CELL_HEIGHT || y > height + CELL_HEIGHT) continue;

          // The flow: two warped waves give a direction, a third the
          // strength, all drifting with time.
          const a = Math.sin(u * 0.34 + t * 0.25 + Math.sin(v * 0.31 - t * 0.2) * 1.4);
          const b = Math.sin(v * 0.42 - t * 0.18 + Math.sin(u * 0.26 + t * 0.15) * 1.2);
          let angle = Math.atan2(b, a);
          // A finer wave over the broad one, so the textures break up into
          // pockets and ripples rather than slabs.
          let strength =
            0.5 +
            0.32 * Math.sin(u * 0.21 + v * 0.17 + t * 0.3 + a * 1.3 + b * 0.7) +
            0.18 * Math.sin(u * 0.9 - v * 0.7 + t * 0.55 + a * 2.1);


          // Near the planet: point into it, stretch, brighten, and take the
          // hidden picture's density, more the closer the mark has been
          // drawn in. Inside the core, fade into the planet.
          let near = 0;
          let core = 1;
          if (pulling) {
            const dx = p.drawn.x - x;
            const dy = p.drawn.y - y;
            const d2 = dx * dx + dy * dy;
            near = p.presence * Math.exp(-d2 / (mass2 * 0.35));
            if (near > 0.002) {
              const inward = Math.atan2(dy, dx);
              angle += Math.atan2(Math.sin(inward - angle), Math.cos(inward - angle)) * near;
              const hidden = picture ? picture[i] : strength;
              strength += (Math.max(hidden, strength) + 0.25 - strength) * near;
              const d = Math.sqrt(d2);
              if (d < CORE) core = d / CORE;
            }
          }

          // Calm areas rule faint horizontal dashes; strong ones take their
          // flow's direction, snapped to one of four. Close to the planet
          // the snap lets go, so marks point straight into it and converge
          // smoothly rather than in four hard spokes.
          let direction: [number, number];
          let alpha: number;
          if (strength < CALM && near < 0.15) {
            direction = DIRECTIONS[0];
            alpha = 0.07 + Math.max(strength, 0) * 0.14;
          } else {
            const quarter = Math.round(((angle % Math.PI) + Math.PI) % Math.PI / (Math.PI / 4)) % 4;
            const snapped = DIRECTIONS[quarter];
            const free = Math.min(Math.max((near - FREE_FROM) / (1 - FREE_FROM), 0), 1);
            if (free > 0) {
              const fx = snapped[0] + (Math.cos(angle) - snapped[0]) * free;
              const fy = snapped[1] + (Math.sin(angle) - snapped[1]) * free;
              const length = Math.hypot(fx, fy) || 1;
              direction = [fx / length, fy / length];
            } else {
              direction = snapped;
            }
            const level = Math.min(Math.max((strength - CALM) / (1 - CALM), 0), 1);
            alpha = 0.14 + Math.pow(level, 1.5) * 0.5;
          }
          alpha = (alpha + near * GLOW) * core * ink;
          if (alpha < 0.02) continue;

          // Longer across than down, as the cells are, blended by direction.
          const across = Math.abs(direction[0]);
          const reach =
            (CELL_WIDTH * 0.36 * across + CELL_HEIGHT * 0.26 * (1 - across)) *
            (1 + near * STRETCH);
          const step = Math.min(STEPS - 1, Math.floor(Math.min(alpha, 1) * STEPS));
          const path = paths[step];
          path.moveTo(x - direction[0] * reach, y - direction[1] * reach);
          path.lineTo(x + direction[0] * reach, y + direction[1] * reach);
        }
      }

      paths.forEach((path, step) => {
        context!.strokeStyle = `rgba(${ORANGE}, ${((step + 0.5) / STEPS).toFixed(2)})`;
        context!.stroke(path);
      });
    }

    /** The field's drift time, slowed by SPEED. */
    let clock = 0;
    let frame = 0;
    let visible = false;
    let last = performance.now();

    /** One frame: ease the planet, advance the drift, draw. */
    function tick(now: number) {
      const p = pointer.current;
      clock += ((now - last) / 1000) * SPEED * 2;
      last = now;
      p.drawn.x += (p.target.x - p.drawn.x) * FOLLOW;
      p.drawn.y += (p.target.y - p.drawn.y) * FOLLOW;
      p.presence += (p.inside - p.presence) * PRESENCE;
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

    redraw.current = still
      ? () => {
          // No easing under reduced motion: the well sits on the pointer.
          const p = pointer.current;
          p.drawn = { ...p.target };
          p.presence = p.inside;
          draw(0, false);
        }
      : () => {
          if (!frame) draw(clock, false);
        };

    // The planet follows the pointer over the parent, so content on top of
    // the canvas keeps its own pointer events.
    function move(event: PointerEvent) {
      const box = canvas!.getBoundingClientRect();
      const p = pointer.current;
      p.target = { x: event.clientX - box.left, y: event.clientY - box.top };
      // Entering: start drawn at the pointer, so nothing sweeps in from a
      // corner.
      if (p.inside === 0 && p.presence < 0.01) p.drawn = { ...p.target };
      p.inside = 1;
      redraw.current();
    }
    function leave() {
      pointer.current.inside = 0;
      redraw.current();
    }
    surface.addEventListener("pointermove", move);
    surface.addEventListener("pointerdown", move);
    surface.addEventListener("pointerleave", leave);

    const resizer = new ResizeObserver(resize);
    resizer.observe(surface);
    resize();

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
      image?.removeEventListener("load", onImageLoad);
      surface.removeEventListener("pointermove", move);
      surface.removeEventListener("pointerdown", move);
      surface.removeEventListener("pointerleave", leave);
      resizer.disconnect();
      watcher.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [canvasRef, imageSource, mass, ink]);
}
