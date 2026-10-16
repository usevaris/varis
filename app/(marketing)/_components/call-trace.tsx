"use client";

import { Bot, Server } from "lucide-react";
import {
  type CSSProperties,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { getLogo } from "@/lib/brand";

/**
 * The hero's picture: one call through Varis, played out. An agent invokes
 * a service, Varis checks it and holds the price, signs and sends the
 * request, validates the answer, and settles. Four example services take
 * turns, one per kind of thing agents buy.
 *
 * Plays only while on screen and the tab is visible. Under reduced motion it
 * shows the first call, complete and still.
 */

type Hue = "teal" | "amber" | "pink" | "blue";

type Scenario = {
  kind: string;
  hue: Hue;
  slug: string;
  price: string;
  input: string;
  method: "GET" | "POST";
  path: string;
  output: string;
  ms: string;
};

const SCENARIOS: Scenario[] = [
  {
    kind: "Data",
    hue: "teal",
    slug: "fx-rates",
    price: "$0.01",
    input: `{ "base": "USD", "to": "EUR" }`,
    method: "GET",
    path: "/rates?base=USD&to=EUR",
    output: `{ "EUR": 0.9214 }`,
    ms: "142 ms",
  },
  {
    kind: "Compute",
    hue: "amber",
    slug: "transcribe",
    price: "$0.05",
    input: `{ "audio_url": "https://…/standup.m4a" }`,
    method: "POST",
    path: "/transcribe",
    output: `{ "text": "Morning, everyone. Quick one…" }`,
    ms: "2,318 ms",
  },
  {
    kind: "Content",
    hue: "pink",
    slug: "market-brief",
    price: "$0.25",
    input: `{ "sector": "solar", "region": "EU" }`,
    method: "GET",
    path: "/briefs?region=EU&sector=solar",
    output: `{ "title": "EU solar, Q3", "body": "…" }`,
    ms: "88 ms",
  },
  {
    kind: "Tool",
    hue: "blue",
    slug: "pdf-to-markdown",
    price: "$0.02",
    input: `{ "url": "https://…/10-k.pdf" }`,
    method: "POST",
    path: "/convert",
    output: `{ "markdown": "# Annual report…" }`,
    ms: "611 ms",
  },
];

type Node = "agent" | "varis" | "service";

type Step = {
  /** Which node is working. */
  at: Node;
  /** A packet in flight on this step, and which way it travels. */
  packet?: { on: "left" | "right"; reverse: boolean };
  glyph: "→" | "←" | "✓";
  verb: string;
  detail: (s: Scenario) => string;
  meta?: (s: Scenario) => string;
};

const STEPS: Step[] = [
  {
    at: "varis",
    packet: { on: "left", reverse: false },
    glyph: "→",
    verb: "invoke",
    detail: (s) => `${s.slug} ${s.input}`,
  },
  {
    at: "varis",
    glyph: "✓",
    verb: "authorise",
    detail: () => "agent key, within its limits",
  },
  {
    at: "varis",
    glyph: "✓",
    verb: "hold",
    detail: (s) => `${s.price} from the owner's balance`,
  },
  {
    at: "service",
    packet: { on: "right", reverse: false },
    glyph: "→",
    verb: "call",
    detail: (s) => `${s.method} ${s.path}`,
    meta: () => "signed",
  },
  {
    at: "varis",
    packet: { on: "right", reverse: true },
    glyph: "←",
    verb: "200",
    detail: (s) => s.output,
    meta: (s) => s.ms,
  },
  {
    at: "varis",
    glyph: "✓",
    verb: "validate",
    detail: () => "matches the output schema",
  },
  {
    at: "agent",
    packet: { on: "left", reverse: true },
    glyph: "✓",
    verb: "settle",
    detail: (s) => `${s.price}, and the answer goes back`,
  },
];

const STEP_MS = 850;
const FIRST_STEP_MS = 600;
const HOLD_MS = 3200;
const FADE_MS = 360;

export function CallTrace() {
  const ref = useRef<HTMLDivElement>(null);
  const [scenarioIndex, setScenarioIndex] = useState(0);
  // How many steps have happened: 0 is before the call starts.
  const [step, setStep] = useState(0);
  const [fading, setFading] = useState(false);
  const [playing, setPlaying] = useState(false);
  const still = useSyncExternalStore(
    subscribeToReducedMotion,
    prefersReducedMotion,
    () => false,
  );

  // Play only while on screen and the tab is in front, and never under
  // reduced motion, which shows the first call complete instead.
  useEffect(() => {
    const node = ref.current;
    if (!node || still) return;
    let onScreen = false;
    const update = () => setPlaying(onScreen && !document.hidden);
    const observer = new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting;
      update();
    });
    observer.observe(node);
    document.addEventListener("visibilitychange", update);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", update);
    };
  }, [still]);

  useEffect(() => {
    if (!playing) return;
    if (fading) {
      const timer = window.setTimeout(() => {
        setScenarioIndex((i) => (i + 1) % SCENARIOS.length);
        setStep(0);
        setFading(false);
      }, FADE_MS);
      return () => window.clearTimeout(timer);
    }
    const timer = step < STEPS.length
      ? window.setTimeout(
        () => setStep((s) => s + 1),
        step === 0 ? FIRST_STEP_MS : STEP_MS,
      )
      : window.setTimeout(() => setFading(true), HOLD_MS);
    return () => window.clearTimeout(timer);
  }, [playing, step, fading]);

  const scenario = SCENARIOS[still ? 0 : scenarioIndex];
  const shown = still ? STEPS.length : step;
  const current = shown > 0 && !still ? STEPS[shown - 1] : undefined;
  const active: Node = current?.at ?? "agent";
  const packet = current?.packet;

  return (
    <div
      ref={ref}
      style={{ "--trace-hue": `var(--hue-${scenario.hue})` } as CSSProperties}
      className="trace-card relative overflow-hidden rounded-[20px] border border-line text-left"
    >
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
        <div
          className="flex min-w-0 items-center gap-2.5 transition-opacity duration-300"
          style={{ opacity: fading ? 0 : 1 }}
        >
          <span className="trace-chip shrink-0 rounded-full px-2.5 py-0.5 text-[12px] font-medium">
            {scenario.kind}
          </span>
          <span className="truncate font-mono text-[13px] text-fg/80">
            {scenario.slug}
          </span>
        </div>
        <span
          className="shrink-0 font-mono text-[13px] text-fg/55 transition-opacity duration-300"
          style={{ opacity: fading ? 0 : 1 }}
        >
          {scenario.price} per call
        </span>
      </div>

      <div className="flex items-center px-4 py-6 sm:px-8 sm:py-7">
        <TraceNode active={active === "agent" && current !== undefined} label="Agent">
          <Bot className="hidden size-4 sm:block" strokeWidth={1.75} />
        </TraceNode>
        <Connector packet={packet?.on === "left" ? packet : undefined} step={step} />
        <TraceNode active={active === "varis" && current !== undefined} label="Varis" brand>
          {getLogo("sm")}
        </TraceNode>
        <Connector packet={packet?.on === "right" ? packet : undefined} step={step} />
        <TraceNode active={active === "service" && current !== undefined} label="Your service">
          <Server className="hidden size-4 sm:block" strokeWidth={1.75} />
        </TraceNode>
      </div>

      <ol
        aria-label={`A call to ${scenario.slug}, step by step`}
        className="trace-log h-[236px] border-t border-line px-4 py-4 font-mono text-[12.5px] leading-[28px] transition-opacity sm:px-5 sm:text-[13px]"
        style={{ opacity: fading ? 0 : 1, transitionDuration: `${FADE_MS}ms` }}
      >
        {STEPS.slice(0, shown).map((item, i) => (
          <li
            key={`${scenarioIndex}-${i}`}
            className="trace-line grid grid-cols-[1.25rem_5.25rem_minmax(0,1fr)_auto] items-baseline gap-x-2"
          >
            <span className={item.glyph === "✓" ? "trace-check" : "text-fg/35"}>
              {item.glyph}
            </span>
            <span className="text-fg/50">{item.verb}</span>
            <span className="truncate text-fg/85">{item.detail(scenario)}</span>
            <span className="text-fg/40">{item.meta?.(scenario)}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

function subscribeToReducedMotion(onChange: () => void) {
  const query = window.matchMedia(REDUCED_MOTION);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function prefersReducedMotion() {
  return window.matchMedia(REDUCED_MOTION).matches;
}

function TraceNode({
  active,
  label,
  brand = false,
  children,
}: {
  active: boolean;
  label: string;
  brand?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div
      data-active={active}
      aria-label={brand ? label : undefined}
      className="trace-node flex h-10 shrink-0 items-center gap-2 rounded-full border border-line bg-bg px-3 text-[13px] font-medium sm:px-4"
    >
      {children}
      {!brand && <span>{label}</span>}
    </div>
  );
}

function Connector({
  packet,
  step,
}: {
  packet?: { reverse: boolean };
  step: number;
}) {
  return (
    <div className="relative mx-1.5 h-px min-w-3 flex-1 bg-line-strong sm:mx-3">
      {packet && (
        // Keyed by step, so each step's packet starts its own journey.
        <span
          key={step}
          aria-hidden
          className="trace-packet"
          data-reverse={packet.reverse}
        />
      )}
    </div>
  );
}
