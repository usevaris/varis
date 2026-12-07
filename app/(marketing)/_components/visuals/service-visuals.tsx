import { highlightLine } from "../code";
import { Reveal } from "../reveal";
import { Panel, PanelRow } from "./panel";
import type { CSSProperties } from "react";

// The agent services page's mock-ups, with one example service throughout:
// lockfile-audit, at 2 cents per request. Amounts follow the real fees: the
// agent pays the price plus 2.5%, and the provider keeps the price less 10%
// (supabase/schemas/private/helpers/fee.sql, supabase/tests/fee_test.sql). Header names and the code sample match
// lib/crypto/signing.ts and the SDK's docs/agents.md.

const TRANSCRIPT: { text: string; kind: "prompt" | "step" | "result" | "paid" }[] = [
  { text: "> Check this project's dependencies for known vulnerabilities.", kind: "prompt" },
  { text: 'Searching Varis for "dependency audit"', kind: "step" },
  { text: "  lockfile-audit · 2 cents per request", kind: "result" },
  { text: "Calling lockfile-audit with package-lock.json", kind: "step" },
  { text: "  2 vulnerable packages", kind: "result" },
  { text: "  semver 7.5.1, fixed in 7.5.2", kind: "result" },
  { text: "  ws 8.11.0, fixed in 8.17.1", kind: "result" },
  { text: "Paid 2.05 cents (1.8 cents to the provider, 0.25 cents in fees)", kind: "paid" },
];

const TRANSCRIPT_CLASSES = {
  prompt: "text-fg",
  step: "text-fg/55",
  result: "text-fg/80",
  paid: "text-link",
};

/** Section 01: a coding agent finding, paying for, and calling a service. */
export function AgentTranscript() {
  return (
    <Reveal>
      <Panel title="Coding agent">
        <ol className="overflow-x-auto px-4 py-4 font-mono text-[12.5px] leading-[1.85] sm:text-[13px]">
          {TRANSCRIPT.map((line, i) => (
            <li
              key={i}
              className={`seq whitespace-pre ${TRANSCRIPT_CLASSES[line.kind]} ${
                line.kind === "step" || line.kind === "paid" ? "mt-2" : ""
              }`}
              style={{ "--seq": `${250 + i * 220}ms` } as CSSProperties}
            >
              {line.text}
            </li>
          ))}
        </ol>
      </Panel>
    </Reveal>
  );
}

const SERVICE_KINDS = [
  {
    title: "Code review",
    line: "Find bugs and security flaws in a diff before it merges.",
    example: "diff-review",
    price: "40 cents",
  },
  {
    title: "Dependency checks",
    line: "Report known vulnerabilities and licence problems in a lockfile, with the versions that fix them.",
    example: "lockfile-audit",
    price: "2 cents",
  },
  {
    title: "Build and test analysis",
    line: "Explain why a build failed, and spot tests that fail at random.",
    example: "build-triage",
    price: "10 cents",
  },
  {
    title: "Documentation lookup",
    line: "Return current docs for a library at the exact version the project uses.",
    example: "versioned-docs",
    price: "1 cent",
  },
];

/**
 * Section 02: the four kinds of service, each card with an example service
 * and its price per request.
 */
export function ServiceCards() {
  return (
    <ul className="grid gap-px border border-line bg-line sm:grid-cols-2">
      {SERVICE_KINDS.map((kind, i) => (
        <li key={kind.title} className="flex flex-col bg-bg p-5">
          <Reveal delay={i * 80} className="flex flex-1 flex-col">
            <h3 className="site-title">{kind.title}</h3>
            <p className="mt-2 flex-1 text-[14px] leading-relaxed text-fg/70">{kind.line}</p>
            <div className="mt-5 flex items-baseline justify-between gap-3 border-t border-line pt-3 text-[13px]">
              <span className="min-w-0 truncate font-mono text-fg/80">{kind.example}</span>
              <span className="shrink-0 text-fg tabular-nums">{kind.price} per request</span>
            </div>
            <span className="site-label mt-2">Example</span>
          </Reveal>
        </li>
      ))}
    </ul>
  );
}

/** Lines of the route, with the SDK's additions marked. */
const ROUTE_LINES: { code: string; added?: boolean }[] = [
  { code: `import { Varis } from "@usevaris/sdk";`, added: true },
  { code: `import { auditLockfile, type Audit, type AuditRequest } from "@/lib/audit";` },
  { code: `` },
  { code: `const varis = new Varis();`, added: true },
  { code: `` },
  { code: `varis.services.define<AuditRequest, Audit>({`, added: true },
  { code: `  slug: "lockfile-audit",`, added: true },
  { code: `  name: "Lockfile audit",`, added: true },
  { code: `  description: "Finds known vulnerabilities in a lockfile.",`, added: true },
  { code: `  service_type: "tool",`, added: true },
  { code: `  categories: ["security"],`, added: true },
  { code: `  path: "/v1/audit",`, added: true },
  { code: `  price_cents: 2,`, added: true },
  { code: `});`, added: true },
  { code: `` },
  { code: `export async function POST(request: Request) {` },
  { code: `  if (!(await varis.requests.verify(request))) {`, added: true },
  { code: `    return new Response("Unauthorized", { status: 401 });`, added: true },
  { code: `  }`, added: true },
  { code: `  const { lockfile } = await request.json();` },
  { code: `  return Response.json(await auditLockfile(lockfile));` },
  { code: `}` },
];

const TERMINAL_LINES = [
  "$ varis login",
  "✓ Signed in.",
  "$ varis init",
  "✓ Created varis.json.",
  "$ varis publish",
  "✓ Built varis.json: 1 service.",
  "✓ lockfile-audit is live at 2 cents per request.",
];

/** Section 03: the route with the SDK added, and the CLI publishing it. */
export function EditorAndTerminal() {
  return (
    <Reveal className="grid gap-4">
      <Panel title="app/api/v1/audit/route.ts">
        <pre className="overflow-x-auto py-3 font-mono text-[12.5px] leading-[1.75] text-fg/80">
          <code>
            {ROUTE_LINES.map((line, i) => (
              <div
                key={i}
                className={`flex whitespace-pre ${line.added ? "bg-orange-50" : ""}`}
              >
                <span
                  aria-hidden
                  className={`w-7 shrink-0 select-none text-center ${
                    line.added ? "text-link" : "text-transparent"
                  }`}
                >
                  +
                </span>
                <span className="pr-4">{line.code === "" ? " " : highlightLine(line.code, i)}</span>
              </div>
            ))}
          </code>
        </pre>
        <p className="border-t border-line px-4 py-2.5 text-[12px] text-muted">
          Lines marked + are the SDK.
        </p>
      </Panel>
      <Panel title="Terminal">
        <pre className="overflow-x-auto px-4 py-3 font-mono text-[12.5px] leading-[1.85] text-fg/80">
          <code>
            {TERMINAL_LINES.map((line, i) => (
              <div key={i} className={`whitespace-pre ${line.startsWith("✓") ? "text-fg/60" : ""}`}>
                {line.startsWith("$ ") ? highlightLine(line, i) : line}
              </div>
            ))}
          </code>
        </pre>
      </Panel>
    </Reveal>
  );
}

const SIGNED_HEADERS = [
  { name: "Host", value: "api.example.com" },
  { name: "Content-Type", value: "application/json" },
  { name: "X-Varis-Invocation-Id", value: "var_invk_7Rk2pQ9xWm", signed: true },
  { name: "X-Varis-Timestamp", value: "1795392000", signed: true },
  { name: "X-Varis-Key-Id", value: "varis-2026-10", signed: true },
  { name: "X-Varis-Signature", value: "q3J0b1hW…t8Zp2A==", signed: true },
];

/** Section 04: the request a provider's server receives, signed. */
export function SignedRequest() {
  return (
    <Reveal>
      <Panel title="Request to your server">
        <div className="overflow-x-auto px-4 py-4 font-mono text-[12.5px] leading-[1.85]">
          <p className="whitespace-pre text-fg">POST /v1/audit HTTP/1.1</p>
          {SIGNED_HEADERS.map((header) => (
            <p
              key={header.name}
              className={`whitespace-pre ${header.signed ? "text-fg" : "text-fg/55"}`}
            >
              <span className={header.signed ? "text-link" : ""}>{header.name}</span>: {header.value}
            </p>
          ))}
          <p className="mt-3 whitespace-pre text-fg/55">{`{"lockfile": "..."}`}</p>
        </div>
        <p className="flex items-center gap-2 border-t border-line px-4 py-3 text-[14px] text-fg">
          <span aria-hidden className="size-2 bg-brand" />
          Verified: sent by Varis, unchanged
        </p>
      </Panel>
    </Reveal>
  );
}

/** Section 05: one 10-cent request, and a month of them. */
export function RequestBreakdown() {
  return (
    <Reveal>
      <Panel title="One request at 10 cents">
        <PanelRow label="Agent pays" value="10.25 cents" />
        <PanelRow label="You earn" value="9 cents" emphasis />
        <PanelRow label="Varis fees" value="1.25 cents" />
        <div className="px-4 py-5">
          <p className="text-[13px] text-muted">1,000 requests a day for 30 days</p>
          <p className="mt-1 text-[1.5rem] leading-none font-[350] tracking-[-0.02em] tabular-nums">
            $2,700.00 earned
          </p>
        </div>
      </Panel>
    </Reveal>
  );
}
