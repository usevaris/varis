import { ArrowRight, FileText, Pause } from "lucide-react";
import type { CSSProperties } from "react";

/**
 * The pictures in the "what agents buy" tiles: what each kind of service
 * actually hands back to an agent. All decorative; each tile's text says
 * what it shows.
 */

/* -------------------------------------------------------------------------- */
/* Data: a rates widget                                                       */
/* -------------------------------------------------------------------------- */

const RATES = [
  { code: "EUR", name: "Euro", rate: "0.9214", change: -0.12, points: [6, 7, 6.5, 7.4, 7.1, 6.8, 6.2, 6.5, 5.9, 5.6, 5.8, 5.3] },
  { code: "GBP", name: "British pound", rate: "0.7861", change: 0.08, points: [4, 4.4, 4.1, 4.9, 5.2, 5, 5.6, 5.4, 5.9, 6.1, 5.8, 6.3] },
  { code: "JPY", name: "Japanese yen", rate: "151.42", change: 0.31, points: [3, 3.6, 3.3, 4.2, 4.8, 4.5, 5.4, 6.1, 5.8, 6.6, 7.2, 7.5] },
  { code: "NGN", name: "Nigerian naira", rate: "1,542.10", change: -0.04, points: [6, 5.8, 6.2, 6.1, 5.9, 6.3, 6, 5.7, 5.9, 5.8, 5.6, 5.7] },
];

export function RatesWidget() {
  return (
    <div aria-hidden className="glass w-full max-w-[460px] rounded-[26px] p-5">
      <div className="flex items-baseline justify-between">
        <p className="font-mono text-[13px] font-medium">fx-rates</p>
        <p className="text-[12px] text-fg/55">1 USD · live</p>
      </div>
      <ul className="mt-3 divide-y divide-fg/[0.08]">
        {RATES.map((rate) => (
          <li key={rate.code} className="grid grid-cols-[1fr_auto_72px] items-center gap-4 py-2.5">
            <span className="min-w-0">
              <span className="block text-[14px] font-medium">{rate.code}</span>
              <span className="block truncate text-[12px] text-fg/50">{rate.name}</span>
            </span>
            <span className="text-right">
              <span className="block font-mono text-[14px] tabular-nums">{rate.rate}</span>
              <span
                className={`block text-[11.5px] tabular-nums ${rate.change < 0 ? "text-[hsl(var(--hue-red))]" : "text-[hsl(var(--hue-green))]"}`}
              >
                {rate.change > 0 ? "+" : ""}
                {rate.change.toFixed(2)}%
              </span>
            </span>
            <Sparkline points={rate.points} falling={rate.change < 0} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function Sparkline({ points, falling }: { points: number[]; falling: boolean }) {
  const width = 72;
  const height = 28;
  const max = Math.max(...points);
  const min = Math.min(...points);
  const coords = points.map((value, i) => {
    const x = (i / (points.length - 1)) * width;
    const y = height - 2 - ((value - min) / (max - min || 1)) * (height - 4);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const colour = falling ? "hsl(var(--hue-red))" : "hsl(var(--hue-green))";
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-7 w-[72px] overflow-visible">
      <polyline
        points={coords.join(" ")}
        fill="none"
        stroke={colour}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/* -------------------------------------------------------------------------- */
/* Compute: a transcription                                                   */
/* -------------------------------------------------------------------------- */

// Fixed bar heights, so the waveform is the same on the server and client.
const WAVE = [
  3, 5, 8, 6, 11, 15, 9, 13, 18, 12, 7, 10, 16, 20, 14, 9, 6, 11, 17, 13, 8, 5, 9, 14, 19, 15,
  10, 7, 12, 16, 11, 6, 4, 8, 13, 17, 12, 9, 6, 10, 14, 9, 5, 3,
];

export function TranscriptCard() {
  return (
    <div aria-hidden className="glass w-full rounded-[24px] p-4">
      <div className="flex items-center gap-3">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-fg text-bg">
          <Pause className="size-3.5" fill="currentColor" strokeWidth={0} />
        </span>
        <div className="flex h-10 flex-1 items-center gap-[2px]">
          {WAVE.map((height, i) => (
            <span
              key={i}
              style={{ height: `${height * 2}px` }}
              className={`flex-1 rounded-full ${i < 17 ? "bg-[hsl(var(--hue-amber))]" : "bg-fg/20"}`}
            />
          ))}
        </div>
      </div>
      <div className="mt-4 space-y-2 text-[13px] leading-snug">
        <p className="flex gap-3">
          <span className="shrink-0 font-mono text-[11.5px] text-fg/40">00:00</span>
          <span>Morning, everyone. Quick one today.</span>
        </p>
        <p className="flex gap-3">
          <span className="shrink-0 font-mono text-[11.5px] text-fg/40">00:04</span>
          <span>The Lisbon launch moves to the 14th.</span>
        </p>
        <p className="flex gap-3 text-fg/45">
          <span className="shrink-0 font-mono text-[11.5px]">00:09</span>
          <span>Priya, can you take the press list…</span>
        </p>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Content: a research brief                                                  */
/* -------------------------------------------------------------------------- */

export function BriefCard() {
  return (
    <div aria-hidden className="w-full rounded-[22px] bg-white p-5 text-[#1d1d1f] shadow-[0_0_0_0.5px_rgb(0_0_0/0.08),0_20px_40px_-16px_rgb(0_0_0/0.35)]">
      <p className="text-[11px] font-semibold tracking-[0.08em] text-[hsl(var(--hue-pink))] uppercase">
        Market brief
      </p>
      <p className="mt-2 font-[family-name:var(--font-ubuntu)] text-[19px] leading-tight font-medium tracking-[-0.015em]">
        EU solar, Q3: installs up, prices down
      </p>
      <p className="mt-2 text-[12px] text-black/45">Northwind Research · 6 min read</p>
      <p className="fade-out-bottom mt-3 h-[66px] overflow-hidden text-[13px] leading-relaxed text-black/70">
        Installations rose 18% on the quarter as module prices fell for a fifth
        straight period. Germany and Spain led, while grid connection queues in
        Italy held back what would have been a record.
      </p>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Tools: a PDF in, Markdown out                                              */
/* -------------------------------------------------------------------------- */

export function PdfToMarkdown() {
  return (
    <div aria-hidden className="flex w-full items-center gap-3 sm:gap-5">
      <div className="relative aspect-[8.5/11] w-[38%] shrink-0 rotate-[-2deg] rounded-[6px] bg-white p-[7%] text-[#1d1d1f] shadow-[0_0_0_0.5px_rgb(0_0_0/0.1),0_24px_40px_-16px_rgb(0_0_0/0.45)]">
        <p className="text-[clamp(6px,1vw,9px)] font-bold tracking-[0.1em] text-black/50 uppercase">
          Acme Corporation
        </p>
        <p className="mt-1 text-[clamp(8px,1.4vw,13px)] leading-tight font-semibold">
          Annual Report 2026
        </p>
        <p className="mt-[8%] text-[clamp(6px,1vw,9px)] font-semibold">Item 1A. Risk Factors</p>
        <div className="mt-[5%] space-y-[4%]">
          {[100, 94, 98, 72, 0, 100, 91, 96, 84, 0, 97, 88].map((width, i) => (
            <span
              key={i}
              style={{ width: `${width}%` } as CSSProperties}
              className={`block h-[3px] rounded-full ${width ? "bg-black/15" : "h-1 bg-transparent"}`}
            />
          ))}
        </div>
        <span className="absolute right-[7%] bottom-[5%] flex items-center gap-1 text-[clamp(6px,0.9vw,8px)] text-black/40">
          <FileText className="size-2.5" /> 1 of 112
        </span>
      </div>

      <span className="glass flex size-10 shrink-0 items-center justify-center rounded-full">
        <ArrowRight className="size-4" strokeWidth={2} />
      </span>

      <div className="window min-w-0 flex-1 rounded-[16px] p-4 font-mono text-[11.5px] leading-[1.7] sm:text-[12.5px]">
        <p className="text-[hsl(var(--hue-violet))]"># Annual Report 2026</p>
        <p className="mt-1 text-[hsl(var(--hue-violet))]">## Item 1A. Risk Factors</p>
        <p className="mt-2 text-fg/75">
          Our three largest customers accounted for <span className="font-semibold text-fg">**41%**</span>{" "}
          of revenue in fiscal 2026. The loss of any one of them…
        </p>
        <p className="mt-2 text-fg/40">- Single-source components</p>
        <p className="text-fg/40">- Floating-rate debt</p>
      </div>
    </div>
  );
}
