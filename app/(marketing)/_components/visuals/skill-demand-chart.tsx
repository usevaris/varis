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

// ---------------------------------------------------------------------------
// Data. Update the rows here; the layout reads everything from this array.
// Rows are drawn in this order, fastest growth first.
// ---------------------------------------------------------------------------

export type SectorDemand = {
  sector: string;
  /** Share of all public specialised skills, in percent. */
  skillsShare: number;
  /** Share of skill installs over the last 30 days, in percent. */
  installsShare: number;
  /** Growth in daily installs, February to November 2026, as a multiple. */
  growth: number;
};

export const SECTOR_DEMAND: SectorDemand[] = [
  {
    sector: "Media, video & 3D",
    skillsShare: 6.7,
    installsShare: 20.8,
    growth: 60,
  },
  {
    sector: "Business & marketing",
    skillsShare: 9.4,
    installsShare: 16.3,
    growth: 26,
  },
  {
    sector: "Design & frontend",
    skillsShare: 8.7,
    installsShare: 12.7,
    growth: 10,
  },
  {
    sector: "Research, data & finance",
    skillsShare: 7.4,
    installsShare: 1.9,
    growth: 9.0,
  },
  {
    sector: "Writing & documents",
    skillsShare: 8.1,
    installsShare: 3.7,
    growth: 5.9,
  },
  {
    sector: "Agent workflows",
    skillsShare: 14.5,
    installsShare: 12.7,
    growth: 5.2,
  },
  {
    sector: "Software engineering",
    skillsShare: 30.7,
    installsShare: 14.0,
    growth: 4.3,
  },
  {
    sector: "Infrastructure & security",
    skillsShare: 6.0,
    installsShare: 15.7,
    growth: 2.6,
  },
];

export const SKILL_DEMAND_TITLE = "State of agent skills (Feb-Nov 2026)";

const SOURCE =
  "Source: Varis, The agent skills supply chain (November 2026). Installs from the skills.sh trending list, excluding templated repositories.";

const SERIES = {
  skills: { label: "Share of skills", colour: "var(--graphite-300)" },
  installs: {
    label: "Share of installs",
    colour: "var(--graphite-700)",
  },
  growth: {
    label: "Growth in daily installs",
    colour: "var(--brand)",
  },
} as const;

/** The two share bars use one scale, 0 to this many percent. */
const SCALE_MAX = 35;

/**
 * The growth bar is relative: each sector's growth as a fraction of the
 * fastest, which runs the full width. It shares the chart's length, not the
 * percent scale, so it's labelled with its multiple ("60x"), never a
 * percent.
 */
const GROWTH_MAX = Math.max(...SECTOR_DEMAND.map((row) => row.growth));

// ---------------------------------------------------------------------------
// Geometry, in pixels. The SVG is drawn at the container's real width, so
// text stays at its set size instead of scaling with the chart.
// ---------------------------------------------------------------------------

// Thick enough that neighbouring value labels, one per bar, clear each
// other when two bars end at nearly the same length.
const BAR = 12; // Thickness of one bar.
const BAR_GAP = 2; // The surface gap between a group's bars.
const BARS_PER_GROUP = 3;
const GROUP_HEIGHT = BAR * BARS_PER_GROUP + BAR_GAP * (BARS_PER_GROUP - 1);
const ROW_GAP = 18; // Air between groups.
const LABEL_SIZE = 13;
const VALUE_SIZE = 11;
const VALUE_ROOM = 42; // Space after the longest bar for its value, "30.7%".
const LABEL_GAP = 16; // Between the sector label and the bars, wide layout.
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
  rowHeight: number;
  height: number;
};

function layoutFor(width: number, labelWidth: number): Layout {
  const narrow = width < NARROW_BELOW;
  const barsLeft = narrow ? 0 : labelWidth + LABEL_GAP;
  const barsWidth = Math.max(width - barsLeft - VALUE_ROOM, 40);
  const rowHeight = (narrow ? NARROW_LABEL_LINE : 0) + GROUP_HEIGHT;
  const rows = SECTOR_DEMAND.length;
  return {
    width,
    narrow,
    barsLeft,
    barsWidth,
    rowHeight,
    height: rows * rowHeight + (rows - 1) * ROW_GAP,
  };
}

const percent = (value: number) => `${value.toFixed(1)}%`;
// One decimal, as the paper prints them, except for whole multiples of ten
// or more: 60x, 10x, 9.0x, 2.6x.
const multiple = (value: number) =>
  `${Number.isInteger(value) && value >= 10 ? value : value.toFixed(1)}x`;

/**
 * Section 02: share of skills against share of installs by sector, and each
 * sector's growth in daily installs, as three bars per sector. Orange is
 * growth, so the eye goes there; light graphite is supply, and dark
 * graphite is the share of installs.
 */
export function SkillDemandChart() {
  const containerRef = useRef<HTMLDivElement>(null);
  // Unknown until the container is measured. The chart is drawn only then,
  // so a phone never gets the wide layout's width before scripts run.
  const [width, setWidth] = useState<number>();
  const labelWidth = useLongestLabelWidth(containerRef);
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

  const layout = width === undefined ? undefined : layoutFor(width, labelWidth);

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
      {/* The card. On a wide screen it runs left past the content's 3rem
          padding and halfway into the number margin (1.75rem of its
          3.5rem), and right past the padding and 15% of the way into
          the sources margin (--sources-width, site.css). It sits above
          both, so the sticky section number slides under the card as the
          section scrolls. The page's own colour, but
          solid: only the border sets it apart, and nothing shows through. */}
      <div className="relative z-10 border border-line bg-page p-5 sm:p-7 lg:-ml-[4.75rem] lg:mr-[calc(-3rem-var(--sources-width)*0.15)]">
        <div className="flex flex-wrap items-baseline justify-between gap-x-8 gap-y-3">
          <h3 className="site-title">{SKILL_DEMAND_TITLE}</h3>
          <Legend />
        </div>

        <div ref={containerRef} className="relative mt-7">
          {layout && (
            <svg
              role="img"
              aria-label={SKILL_DEMAND_TITLE}
              width={layout.width}
              height={layout.height}
              viewBox={`0 0 ${layout.width} ${layout.height}`}
              data-revealed={revealed}
              className="site-chart block overflow-visible"
              onPointerLeave={() => setHovered(undefined)}
            >
              {SECTOR_DEMAND.map((row, index) => (
                <SectorGroup
                  key={row.sector}
                  row={row}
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
              row={SECTOR_DEMAND[hovered.index]}
              at={hovered}
              width={layout.width}
            />
          )}
        </div>
      </div>

      <DataTable />
      <figcaption className="mt-4 max-w-[36rem] text-[12px] leading-relaxed text-muted">
        {SOURCE}
      </figcaption>
    </figure>
  );
}

function SectorGroup({
  row,
  index,
  layout,
  dimmed,
  onHover,
}: {
  row: SectorDemand;
  index: number;
  layout: Layout;
  dimmed: boolean;
  onHover: (index: number, event: PointerEvent<SVGRectElement>) => void;
}) {
  const { narrow, barsLeft, barsWidth, rowHeight, width } = layout;
  const top = index * (rowHeight + ROW_GAP);
  const barsTop = top + (narrow ? NARROW_LABEL_LINE : 0);
  const shareLength = (value: number) =>
    (Math.min(value, SCALE_MAX) / SCALE_MAX) * barsWidth;
  const groupMiddle = barsTop + GROUP_HEIGHT / 2;
  // Narrow: the label sits on its own line above the bars.
  const labelY = narrow ? top + NARROW_LABEL_LINE / 2 - 3 : groupMiddle;
  const barY = (position: number) => barsTop + position * (BAR + BAR_GAP);

  const bars = [
    {
      length: shareLength(row.skillsShare),
      label: percent(row.skillsShare),
      colour: SERIES.skills.colour,
      strong: false,
    },
    {
      length: shareLength(row.installsShare),
      label: percent(row.installsShare),
      colour: SERIES.installs.colour,
      strong: true,
    },
    {
      length: (row.growth / GROWTH_MAX) * barsWidth,
      label: multiple(row.growth),
      colour: SERIES.growth.colour,
      strong: true,
    },
  ];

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
        {row.sector}
      </text>

      {bars.map((bar, position) => {
        const y = barY(position);
        const delay = (index * BARS_PER_GROUP + position) * BAR_STAGGER_MS;
        return (
          <g
            key={bar.colour}
            style={{ "--bar-delay": `${delay}ms` } as CSSProperties}
          >
            {/* Square ends, as the brand's corners are. */}
            <rect
              x={barsLeft}
              y={y}
              width={bar.length}
              height={BAR}
              className="site-chart-bar"
              style={{ fill: bar.colour }}
            />
            <text
              x={barsLeft + bar.length + 6}
              y={y + BAR / 2}
              dominantBaseline="central"
              fontSize={VALUE_SIZE}
              className="site-chart-value tabular-nums"
              style={{ fill: bar.strong ? "var(--fg)" : "var(--muted)" }}
            >
              {bar.label}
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

function Legend() {
  return (
    // ml-auto: right-aligned beside the title, and still right-aligned on
    // its own line when the two don't fit side by side.
    <ul className="ml-auto flex flex-wrap justify-end gap-x-5 gap-y-2 text-[12px] text-fg/75">
      <li className="flex items-center gap-2">
        <span
          aria-hidden
          className="h-2.5 w-3.5"
          style={{ background: SERIES.skills.colour }}
        />
        {SERIES.skills.label}
      </li>
      <li className="flex items-center gap-2">
        <span
          aria-hidden
          className="h-2.5 w-3.5"
          style={{ background: SERIES.installs.colour }}
        />
        {SERIES.installs.label}
      </li>
      <li className="flex items-center gap-2">
        <span
          aria-hidden
          className="h-2.5 w-3.5"
          style={{ background: SERIES.growth.colour }}
        />
        {SERIES.growth.label}
      </li>
    </ul>
  );
}

/** The sector and all three values, beside the pointer and inside the chart. */
function Tooltip({
  row,
  at,
  width,
}: {
  row: SectorDemand;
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
      <p className="text-[13px] text-fg">{row.sector}</p>
      <dl className="mt-2 space-y-1 text-fg/75">
        <TooltipRow
          colour={SERIES.skills.colour}
          label={SERIES.skills.label}
          value={percent(row.skillsShare)}
        />
        <TooltipRow
          colour={SERIES.installs.colour}
          label={SERIES.installs.label}
          value={percent(row.installsShare)}
        />
        <TooltipRow
          colour={SERIES.growth.colour}
          label={SERIES.growth.label}
          value={multiple(row.growth)}
        />
      </dl>
    </div>
  );
}

function TooltipRow({
  colour,
  label,
  value,
}: {
  colour: string;
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-baseline gap-2">
      <span
        aria-hidden
        className="size-2 shrink-0 translate-y-[1px]"
        style={{ background: colour }}
      />
      <dt className="flex-1">{label}</dt>
      <dd className="text-fg tabular-nums">{value}</dd>
    </div>
  );
}

/** The same data for screen readers, which skip the drawing. */
function DataTable() {
  return (
    // In a div: a table ignores the 1px width sr-only sets, and would
    // widen the page.
    <div className="sr-only">
      <table>
        <caption>{SKILL_DEMAND_TITLE}</caption>
        <thead>
          <tr>
            <th scope="col">Sector</th>
            <th scope="col">{SERIES.skills.label}</th>
            <th scope="col">{SERIES.installs.label}</th>
            <th scope="col">{SERIES.growth.label}</th>
          </tr>
        </thead>
        <tbody>
          {SECTOR_DEMAND.map((row) => (
            <tr key={row.sector}>
              <th scope="row">{row.sector}</th>
              <td>{percent(row.skillsShare)}</td>
              <td>{percent(row.installsShare)}</td>
              <td>{multiple(row.growth)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * The longest sector label's rendered width, so the wide layout's label
 * column fits it exactly. Measured in the page's own font once it has
 * loaded; an estimate until then.
 */
function useLongestLabelWidth(ref: RefObject<HTMLElement | null>) {
  const [width, setWidth] = useState(180);
  useEffect(() => {
    let cancelled = false;
    void document.fonts.ready.then(() => {
      const element = ref.current;
      const context = document.createElement("canvas").getContext("2d");
      if (cancelled || !element || !context) return;
      const style = getComputedStyle(element);
      context.font = `${style.fontWeight} ${LABEL_SIZE}px ${style.fontFamily}`;
      const longest = Math.max(
        ...SECTOR_DEMAND.map((row) => context.measureText(row.sector).width),
      );
      setWidth(Math.ceil(longest));
    });
    return () => {
      cancelled = true;
    };
  }, [ref]);
  return width;
}

/**
 * Whether the chart has been seen: false until a third of it is in view,
 * then true for good. site.css runs the entrance off it (.site-chart), and
 * skips it under reduced motion.
 */
function useFirstReveal(ref: RefObject<HTMLElement | null>): boolean {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        setSeen(true);
        observer.disconnect();
      },
      { threshold: 0.3 },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return seen;
}
