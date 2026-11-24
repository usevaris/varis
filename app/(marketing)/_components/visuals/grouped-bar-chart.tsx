"use client";

import {
  type CSSProperties,
  type PointerEvent,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { type BleedLeft, type BleedRight, BleedCard } from "../bleed-card";
import { useFirstReveal } from "../use-first-reveal";

// A horizontal bar chart in a bleeding card: one group of bars per row, one
// bar per series. The homepage's section 02 chart and the research papers'
// charts are all this, with their own rows and series.

export type BarSeries = {
  label: string;
  /** A colour token, such as `var(--graphite-300)`. */
  colour: string;
  /**
   * The value that runs the bars' full length. Series that share a scale
   * share a max; a relative series, such as growth, uses its largest value.
   */
  max: number;
  format: (value: number) => string;
  /** Values in ink rather than muted, for the series the chart is about. */
  strong?: boolean;
};

export type BarRow = {
  label: string;
  /** One per series, in the series' order. */
  values: number[];
  /** Draws the row's bars in brand orange, to set it apart. */
  accent?: boolean;
};

// ---------------------------------------------------------------------------
// Geometry, in pixels. The SVG is drawn at the container's real width, so
// text stays at its set size instead of scaling with the chart.
// ---------------------------------------------------------------------------

// Thick enough that neighbouring value labels, one per bar, clear each
// other when two bars end at nearly the same length.
const BAR = 12; // Thickness of one bar.
const BAR_GAP = 2; // The surface gap between a group's bars.
const ROW_GAP = 18; // Air between groups.
const LABEL_SIZE = 13;
const VALUE_SIZE = 11;
const VALUE_ROOM = 42; // Space after the longest bar for its value, "30.7%".
const LABEL_GAP = 16; // Between the row label and the bars, wide layout.
const NARROW_LABEL_LINE = 24; // The label line above a group, narrow layout.
const NARROW_BELOW = 520; // Under this width, labels move above their bars.

// The entrance, the first time the chart comes into view: every bar grows
// from zero to its value in reading order, each starting this long after
// the one before. The motion itself lives in site.css (.site-chart).
const BAR_STAGGER_MS = 70;

type Layout = {
  width: number;
  narrow: boolean;
  barsLeft: number;
  barsWidth: number;
  groupHeight: number;
  rowHeight: number;
  height: number;
};

function layoutFor(
  width: number,
  labelWidth: number,
  rows: number,
  bars: number,
): Layout {
  const narrow = width < NARROW_BELOW;
  const barsLeft = narrow ? 0 : labelWidth + LABEL_GAP;
  const barsWidth = Math.max(width - barsLeft - VALUE_ROOM, 40);
  const groupHeight = BAR * bars + BAR_GAP * (bars - 1);
  const rowHeight = (narrow ? NARROW_LABEL_LINE : 0) + groupHeight;
  return {
    width,
    narrow,
    barsLeft,
    barsWidth,
    groupHeight,
    rowHeight,
    height: rows * rowHeight + (rows - 1) * ROW_GAP,
  };
}

/**
 * A titled bar chart. With more than one series it carries a legend; with
 * one, the title names it. Hovering a row dims the others and shows its
 * values; screen readers get the same data as a table.
 */
export function GroupedBarChart({
  title,
  rows,
  series,
  source,
  left,
  right,
}: {
  title: string;
  rows: BarRow[];
  series: BarSeries[];
  /** Where the data comes from, under the card. */
  source: string;
  left?: BleedLeft;
  right?: BleedRight;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  // Unknown until the container is measured. The chart is drawn only then,
  // so a phone never gets the wide layout's width before scripts run.
  const [width, setWidth] = useState<number>();
  const labelWidth = useLongestLabelWidth(containerRef, rows);
  const revealed = useFirstReveal(containerRef);
  const [hovered, setHovered] = useState<{
    index: number;
    x: number;
    y: number;
  }>();

  useLayoutEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) =>
      setWidth(Math.round(entry.contentRect.width))
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const layout = width === undefined
    ? undefined
    : layoutFor(width, labelWidth, rows.length, series.length);

  function track(index: number, event: PointerEvent<SVGRectElement>) {
    const box = containerRef.current?.getBoundingClientRect();
    if (!box) return;
    setHovered({
      index,
      x: event.clientX - box.left,
      y: event.clientY - box.top,
    });
  }

  return (
    <figure>
      {/* Bleeds into the margins, over the sticky section number. */}
      <BleedCard left={left} right={right}>
        <div className="flex flex-wrap items-baseline justify-between gap-x-8 gap-y-3">
          <h3 className="site-title">{title}</h3>
          {series.length > 1 && <Legend series={series} />}
        </div>

        <div ref={containerRef} className="relative mt-7">
          {layout && (
            <svg
              role="img"
              aria-label={title}
              width={layout.width}
              height={layout.height}
              viewBox={`0 0 ${layout.width} ${layout.height}`}
              data-revealed={revealed}
              className="site-chart block overflow-visible"
              onPointerLeave={() => setHovered(undefined)}
            >
              {rows.map((row, index) => (
                <BarGroup
                  key={row.label}
                  row={row}
                  series={series}
                  index={index}
                  layout={layout}
                  dimmed={hovered !== undefined && hovered.index !== index}
                  onHover={track}
                />
              ))}
            </svg>
          )}
          {layout && hovered && (
            <Tooltip
              row={rows[hovered.index]}
              series={series}
              at={hovered}
              width={layout.width}
            />
          )}
        </div>
      </BleedCard>

      <DataTable title={title} rows={rows} series={series} />
      <figcaption className="mt-4 max-w-[36rem] text-[12px] leading-relaxed text-muted">
        {source}
      </figcaption>
    </figure>
  );
}

/** A bar's colour: its series', or orange on an accent row. */
function barColour(row: BarRow, series: BarSeries) {
  return row.accent ? "var(--brand)" : series.colour;
}

function BarGroup({
  row,
  series,
  index,
  layout,
  dimmed,
  onHover,
}: {
  row: BarRow;
  series: BarSeries[];
  index: number;
  layout: Layout;
  dimmed: boolean;
  onHover: (index: number, event: PointerEvent<SVGRectElement>) => void;
}) {
  const { narrow, barsLeft, barsWidth, groupHeight, rowHeight, width } = layout;
  const top = index * (rowHeight + ROW_GAP);
  const barsTop = top + (narrow ? NARROW_LABEL_LINE : 0);
  const groupMiddle = barsTop + groupHeight / 2;
  // Narrow: the label sits on its own line above the bars.
  const labelY = narrow ? top + NARROW_LABEL_LINE / 2 - 3 : groupMiddle;

  return (
    <g
      aria-hidden
      style={{ opacity: dimmed ? 0.35 : 1, transition: "opacity 160ms ease" }}
    >
      {/* Wide: right-aligned against the bars. Narrow: on its own line
          above them, from the left, where the bars start. */}
      <text
        x={narrow ? 0 : barsLeft - LABEL_GAP}
        y={labelY}
        textAnchor={narrow ? "start" : "end"}
        dominantBaseline="central"
        fontSize={LABEL_SIZE}
        style={{ fill: "var(--fg)" }}
      >
        {row.label}
      </text>

      {series.map((one, position) => {
        const value = row.values[position];
        const length = (Math.min(value, one.max) / one.max) * barsWidth;
        const y = barsTop + position * (BAR + BAR_GAP);
        const delay = (index * series.length + position) * BAR_STAGGER_MS;
        return (
          <g
            key={one.label}
            style={{ "--bar-delay": `${delay}ms` } as CSSProperties}
          >
            {/* Square ends, as the brand's corners are. */}
            <rect
              x={barsLeft}
              y={y}
              width={length}
              height={BAR}
              className="site-chart-bar"
              style={{ fill: barColour(row, one) }}
            />
            <text
              x={barsLeft + length + 6}
              y={y + BAR / 2}
              dominantBaseline="central"
              fontSize={VALUE_SIZE}
              className="site-chart-value tabular-nums"
              style={{ fill: one.strong ? "var(--fg)" : "var(--muted)" }}
            >
              {one.format(value)}
            </text>
          </g>
        );
      })}

      {/* The hover target: the whole row, larger than the bars. */}
      <rect
        x={0}
        y={top - ROW_GAP / 2}
        width={width}
        height={rowHeight + ROW_GAP}
        fill="transparent"
        onPointerEnter={(event) => onHover(index, event)}
        onPointerMove={(event) => onHover(index, event)}
      />
    </g>
  );
}

function Legend({ series }: { series: BarSeries[] }) {
  return (
    // ml-auto: right-aligned beside the title, and still right-aligned on
    // its own line when the two don't fit side by side.
    <ul className="ml-auto flex flex-wrap justify-end gap-x-5 gap-y-2 text-[12px] text-fg/75">
      {series.map((one) => (
        <li key={one.label} className="flex items-center gap-2">
          <span
            aria-hidden
            className="h-2.5 w-3.5"
            style={{ background: one.colour }}
          />
          {one.label}
        </li>
      ))}
    </ul>
  );
}

/** The row and all its values, beside the pointer and inside the chart. */
function Tooltip({
  row,
  series,
  at,
  width,
}: {
  row: BarRow;
  series: BarSeries[];
  at: { x: number; y: number };
  width: number;
}) {
  const TOOLTIP_WIDTH = 220;
  const left = Math.min(
    Math.max(at.x + 14, 0),
    Math.max(width - TOOLTIP_WIDTH, 0),
  );
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute z-10 border border-line-strong bg-bg px-3 py-2.5 text-[12px]"
      style={{ left, top: at.y + 14, width: TOOLTIP_WIDTH }}
    >
      <p className="text-[13px] text-fg">{row.label}</p>
      <dl className="mt-2 space-y-1 text-fg/75">
        {series.map((one, position) => (
          <div key={one.label} className="flex items-baseline gap-2">
            <span
              aria-hidden
              className="size-2 shrink-0 translate-y-[1px]"
              style={{ background: barColour(row, one) }}
            />
            <dt className="flex-1">{one.label}</dt>
            <dd className="text-fg tabular-nums">
              {one.format(row.values[position])}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** The same data for screen readers, which skip the drawing. */
function DataTable({
  title,
  rows,
  series,
}: {
  title: string;
  rows: BarRow[];
  series: BarSeries[];
}) {
  return (
    // In a div: a table ignores the 1px width sr-only sets, and would
    // widen the page.
    <div className="sr-only">
      <table>
        <caption>{title}</caption>
        <thead>
          <tr>
            <th scope="col">Group</th>
            {series.map((one) => (
              <th key={one.label} scope="col">
                {one.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label}>
              <th scope="row">{row.label}</th>
              {series.map((one, position) => (
                <td key={one.label}>{one.format(row.values[position])}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * The longest row label's rendered width, so the wide layout's label
 * column fits it exactly. Measured in the page's own font once it has
 * loaded; an estimate until then.
 */
function useLongestLabelWidth(
  ref: RefObject<HTMLElement | null>,
  rows: BarRow[],
) {
  const [width, setWidth] = useState(180);
  // Measured again only when the labels themselves change.
  const labels = rows.map((row) => row.label).join("\n");
  useEffect(() => {
    let cancelled = false;
    void document.fonts.ready.then(() => {
      const element = ref.current;
      const context = document.createElement("canvas").getContext("2d");
      if (cancelled || !element || !context) return;
      const style = getComputedStyle(element);
      context.font = `${style.fontWeight} ${LABEL_SIZE}px ${style.fontFamily}`;
      const longest = Math.max(
        ...labels.split("\n").map((label) => context.measureText(label).width),
      );
      setWidth(Math.ceil(longest));
    });
    return () => {
      cancelled = true;
    };
  }, [ref, labels]);
  return width;
}
