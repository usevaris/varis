import type { CSSProperties, ReactNode } from "react";
import {
  ChevronDown,
  ChevronRight,
  FileCode2,
  FileJson,
  Files,
  Folder,
  GitBranch,
  Search,
} from "lucide-react";
import { highlightLine } from "../code";
import { Screen } from "./screen";

/**
 * A code editor open on Sentinel Labs' review route: the security-review
 * service the hero's agent buys. Sentinel hosts a security model, and this
 * route is how agents reach it. The Varis changes carry source-control
 * gutter marks, as an editor shows changes since the last commit: green for
 * added lines, blue for a modified one. The request check is modified, not
 * added: the route already turned away anyone who wasn't a signed-in user,
 * and now lets Varis's signed requests through as well. The terminal panel below runs `varis publish`, with the CLI's real
 * output, typing the command once the screen scrolls into view.
 */
type Mark = "added" | "modified";

const LINES: { code: string; mark?: Mark }[] = [
  { code: `import { Varis } from "@usevaris/sdk";`, mark: "added" },
  {
    code:
      `import { reviewDiff, validateUser, type Review, type ReviewRequest } from "@/lib/model";`,
  },
  { code: `` },
  { code: `const varis = new Varis();`, mark: "added" },
  { code: `` },
  { code: `varis.services.define<ReviewRequest, Review>({`, mark: "added" },
  { code: `  slug: "security-review",`, mark: "added" },
  { code: `  name: "Security review",`, mark: "added" },
  {
    code: `  description: "Finds security flaws in a code diff, with fixes.",`,
    mark: "added",
  },
  { code: `  service_type: "model",`, mark: "added" },
  { code: `  categories: ["security", "code-review"],`, mark: "added" },
  { code: `  method: "POST",`, mark: "added" },
  { code: `  path: "/review",`, mark: "added" },
  { code: `  price_cents: 40,`, mark: "added" },
  { code: `});`, mark: "added" },
  { code: `` },
  { code: `export async function POST(request: Request) {` },
  {
    code:
      `  if (!((await varis.verifyRequest(request)) || (await validateUser(request))) {`,
    mark: "modified",
  },
  { code: `    return new Response("Unauthorized", { status: 401 });` },
  { code: `  }` },
  { code: `  const { diff, language } = await request.json();` },
  { code: `  return Response.json(await reviewDiff(diff, language));` },
  { code: `}` },
];

const MARK_COLOURS: Record<Mark | "none", string> = {
  added: "bg-[hsl(var(--hue-green))]",
  modified: "bg-[hsl(var(--hue-blue))]",
  none: "",
};

const TREE = [
  { depth: 0, name: "sentinel-api", folder: true, open: true },
  { depth: 1, name: "app", folder: true, open: true },
  { depth: 2, name: "review", folder: true, open: true },
  { depth: 3, name: "route.ts", active: true },
  { depth: 1, name: "lib", folder: true },
  { depth: 1, name: "package.json", json: true },
  { depth: 1, name: "varis.json", json: true },
];

export function EditorWindow({ className = "" }: { className?: string }) {
  return (
    <Screen
      label="Sentinel Labs' review route with three Varis additions, and a terminal running varis publish, which creates the security-review service."
      className={className}
    >
      <div className="flex h-full text-[13.5px]">
        <ActivityBar />
        <Explorer />
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="window-rule flex h-[38px] shrink-0 items-end px-2">
            <span className="flex h-[34px] items-center gap-2 rounded-t-lg bg-fg/[0.05] px-3.5 text-[13px]">
              <FileCode2
                className="size-4 text-[hsl(var(--hue-blue))]"
                strokeWidth={1.75}
              />
              route.ts
              <span className="ml-1 size-2 rounded-full bg-fg/40" />
            </span>
          </div>
          <pre className="min-h-0 flex-1 overflow-hidden py-2 font-mono text-[13.5px] leading-[20px]">
            <code className="block">
              {LINES.map((line, i) => (
                <div key={i} className="flex">
                  <span className="w-12 shrink-0 pr-4 text-right text-fg/25 tabular-nums">
                    {i + 1}
                  </span>
                  <span
                    className={`mr-4 w-[3px] shrink-0 ${MARK_COLOURS[line.mark ?? "none"]}`}
                  />
                  <span className="whitespace-pre text-fg/85">
                    {line.code === "" ? " " : highlightLine(line.code, i)}
                  </span>
                </div>
              ))}
            </code>
          </pre>
          <TerminalPanel />
        </div>
      </div>
    </Screen>
  );
}

function ActivityBar() {
  return (
    <div className="flex w-12 shrink-0 flex-col items-center gap-5 pt-4 text-fg/40 shadow-[inset_-0.5px_0_0_var(--window-chrome)]">
      <Files className="size-[22px] text-fg/80" strokeWidth={1.5} />
      <Search className="size-[22px]" strokeWidth={1.5} />
      <GitBranch className="size-[22px]" strokeWidth={1.5} />
    </div>
  );
}

function Explorer() {
  return (
    <div className="window-sidebar w-[232px] shrink-0 py-3 text-[13px]">
      <p className="px-4 pb-2 text-[11px] font-semibold tracking-[0.06em] text-fg/40 uppercase">
        Explorer
      </p>
      {TREE.map((item) => (
        <p
          key={item.name}
          style={{ paddingLeft: 12 + item.depth * 14 }}
          className={`flex items-center gap-1.5 py-1 pr-3 ${
            item.active ? "bg-[hsl(var(--hue-blue)/0.14)]" : "text-fg/70"
          }`}
        >
          {item.folder
            ? item.open
              ? <ChevronDown className="size-3.5 shrink-0 text-fg/40" />
              : <ChevronRight className="size-3.5 shrink-0 text-fg/40" />
            : <span className="w-3.5 shrink-0" />}
          {item.folder
            ? (
              <Folder
                className="size-4 shrink-0 text-[hsl(var(--hue-blue))]"
                strokeWidth={1.75}
              />
            )
            : item.json
            ? (
              <FileJson
                className="size-4 shrink-0 text-[hsl(var(--hue-amber))]"
                strokeWidth={1.75}
              />
            )
            : (
              <FileCode2
                className="size-4 shrink-0 text-[hsl(var(--hue-blue))]"
                strokeWidth={1.75}
              />
            )}
          <span className="truncate">{item.name}</span>
        </p>
      ))}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* The terminal panel                                                         */
/* -------------------------------------------------------------------------- */

const COMMAND = "varis publish";
const TYPE_START_MS = 900;
const CHAR_MS = 55;
const OUTPUT_MS = TYPE_START_MS + COMMAND.length * CHAR_MS + 450;

const OK = "text-[hsl(var(--hue-green))]";

const OUTPUT: { text: ReactNode; gap: number }[] = [
  { text: <span className={OK}>✓ Built varis.json: 1 service.</span>, gap: 0 },
  { text: <span className="text-fg/75">{"  "}security-review</span>, gap: 120 },
  { text: " ", gap: 700 },
  {
    text: (
      <>
        <span className={OK}>✓ security-review created</span>
        <span className="text-fg/40">(var_srvc_7Hq2Lk9x)</span>
      </>
    ),
    gap: 900,
  },
  { text: " ", gap: 900 },
  { text: <span className={OK}>✓ 1 service: 1 created.</span>, gap: 1000 },
];

// When each output line arrives: after the one before, by its gap.
const ARRIVALS = OUTPUT.reduce<number[]>(
  (times, line) => [...times, (times.at(-1) ?? OUTPUT_MS) + line.gap],
  [],
);
const PROMPT_MS = ARRIVALS[ARRIVALS.length - 1] + 300;

function TerminalPanel() {
  return (
    <div className="h-[246px] shrink-0 shadow-[inset_0_0.5px_0_var(--window-chrome)]">
      <div className="flex h-9 items-center gap-6 px-5 text-[11.5px] font-medium tracking-[0.04em] text-fg/45 uppercase">
        <span>Problems</span>
        <span>Output</span>
        <span className="border-b border-fg/70 pb-1.5 pt-2 text-fg">
          Terminal
        </span>
      </div>
      <pre className="px-5 pt-1 font-mono text-[13.5px] leading-[20px]">
        <code className="block">
          <div className="whitespace-pre">
            <Prompt />
            <span
              className="type-line"
              style={{
                "--chars": COMMAND.length,
                "--seq": `${TYPE_START_MS}ms`,
                "--type-duration": `${COMMAND.length * CHAR_MS}ms`,
              } as CSSProperties}
            >
              {COMMAND}
            </span>
          </div>
          {OUTPUT.map((line, i) => (
            <div
              key={i}
              className="seq whitespace-pre"
              style={{ "--seq": `${ARRIVALS[i]}ms` } as CSSProperties}
            >
              {line.text}
            </div>
          ))}
          <div className="seq whitespace-pre" style={{ "--seq": `${PROMPT_MS}ms` } as CSSProperties}>
            <Prompt />
            <span className="caret inline-block h-[1.1em] w-[0.6em] translate-y-[0.2em] bg-fg/70" />
          </div>
        </code>
      </pre>
    </div>
  );
}

function Prompt() {
  return (
    <span>
      <span className="text-[hsl(var(--hue-blue))]">ada@Lovelace-MacBook-Pro sentinel-api{" "}</span>
      <span className="text-fg/45">%{" "}</span>
    </span>
  );
}
