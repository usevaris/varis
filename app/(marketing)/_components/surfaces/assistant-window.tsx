import type { CSSProperties } from "react";
import { Source_Serif_4 } from "next/font/google";
import { ArrowUp, ChevronDown, GitPullRequest, PanelLeft, Plus, SquarePen, Wrench } from "lucide-react";
import { Screen } from "./screen";

/**
 * The hero's picture, and the start of the page's story. Jordan Ellis runs
 * engineering at Brightline, a small software company. Before shipping
 * v2.3, their assistant buys four things through Varis: a security review of
 * the pull request from Sentinel Labs' model, a check of the dependencies, a
 * run of the GPU kernel tests on a rented H100, and a chapter of a CUDA
 * handbook. $0.40 + $0.05 + $0.90 + $0.30 is $1.65, the figure on the budget
 * widget and in the "what agents buy" tiles.
 *
 * The tool calls are the Varis MCP server's real tool names. The app itself
 * is a generic chat client, not any one product, and like one it uses its
 * own type: the system font for its interface and a serif for the
 * conversation, not the website's Ubuntu (.client-ui in site.css).
 */

const serif = Source_Serif_4({ subsets: ["latin"], weight: ["400", "600"] });
export function AssistantWindow({ className = "" }: { className?: string }) {
  return (
    <Screen
      label="An AI assistant buys a security review, a dependency check, a GPU test run, and a handbook chapter through Varis, then reports what to fix before a release."
      className={className}
    >
      <div className="client-ui flex h-full text-[15px]">
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="window-rule flex h-[52px] shrink-0 items-center justify-center gap-1.5 text-[14px] font-medium">
            Ship v2.3
            <ChevronDown className="size-3.5 text-fg/40" />
          </div>
          <div className="min-h-0 flex-1 overflow-hidden">
            <div className="mx-auto max-w-[760px] px-6 pt-7">
              <UserMessage />
              <ToolCalls />
              <Answer />
            </div>
          </div>
          <Composer />
        </div>
      </div>
    </Screen>
  );
}

const CONVERSATIONS = [
  { group: "Today", items: ["Ship v2.3", "Postgres index tuning", "Q4 roadmap draft"] },
  { group: "Yesterday", items: ["Flaky end-to-end tests", "Investor update", "Design hire brief"] },
];

function Sidebar() {
  return (
    <div className="window-sidebar flex w-[248px] shrink-0 flex-col px-3 pt-4">
      <div className="flex items-center justify-between px-2 text-fg/45">
        <PanelLeft className="size-[18px]" strokeWidth={1.75} />
        <SquarePen className="size-[18px]" strokeWidth={1.75} />
      </div>
      {CONVERSATIONS.map(({ group, items }) => (
        <div key={group} className="mt-6">
          <p className="px-2.5 text-[12px] font-medium text-fg/40">{group}</p>
          <ul className="mt-1.5 space-y-0.5">
            {items.map((item, i) => (
              <li
                key={item}
                className={`truncate rounded-lg px-2.5 py-2 text-[13.5px] ${group === "Today" && i === 0 ? "bg-fg/[0.07] font-medium" : "text-fg/65"}`}
              >
                {item}
              </li>
            ))}
          </ul>
        </div>
      ))}
      <p className="mt-auto mb-4 flex items-center gap-2.5 px-2.5 text-[13.5px] font-medium">
        <span className="flex size-7 items-center justify-center rounded-full bg-[hsl(var(--hue-blue))] text-[12px] text-white">
          J
        </span>
        Jordan Ellis
      </p>
    </div>
  );
}

function UserMessage() {
  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex items-center gap-3 rounded-2xl border border-fg/10 bg-bg/70 py-2.5 pr-5 pl-3">
        <span className="flex size-9 items-center justify-center rounded-lg bg-[hsl(var(--hue-green))] text-white">
          <GitPullRequest className="size-[18px]" strokeWidth={2} />
        </span>
        <span className="leading-tight">
          <span className="block text-[13.5px] font-medium">Release v2.3 · #412</span>
          <span className="block text-[12px] text-fg/45">brightline/app · 38 files changed</span>
        </span>
      </div>
      <p className={`${serif.className} max-w-[80%] rounded-3xl rounded-br-lg bg-fg/[0.07] px-5 py-3 text-[16px] leading-snug`}>
        Before we ship this, get it a proper security review and make sure the
        CUDA kernels still pass on an H100.
      </p>
    </div>
  );
}

const TOOLS = [
  { tool: "search_services", arg: `"security review"`, result: "4 results" },
  { tool: "invoke_service", arg: "security-review", result: "$0.40 · 6.8 s", paid: true },
  { tool: "invoke_service", arg: "cve-lookup", result: "$0.05 · 310 ms", paid: true },
  { tool: "invoke_service", arg: "h100-run", result: "$0.90 · 21.4 s", paid: true },
  { tool: "invoke_service", arg: "cuda-handbook", result: "$0.30 · 95 ms", paid: true },
];

function ToolCalls() {
  return (
    <div
      className="seq mt-7 max-w-[520px] rounded-2xl border border-fg/10 bg-bg/60 text-[13.5px]"
      style={seq(500)}
    >
      <div className="flex items-center gap-2.5 border-b border-fg/[0.08] px-4 py-3">
        <span className="flex size-[22px] items-center justify-center rounded-md bg-fg text-[12px] font-bold text-bg">
          v
        </span>
        <span className="font-medium">Varis</span>
        <span className="text-fg/40">5 tools used</span>
        <ChevronDown className="ml-auto size-4 text-fg/35" />
      </div>
      {TOOLS.map((row, i) => (
        <div
          key={row.arg}
          className="seq grid grid-cols-[132px_minmax(0,1fr)_auto] items-center gap-3 px-4 py-2.5 client-mono text-[12px]"
          style={seq(800 + i * 350)}
        >
          <span className="text-fg/80">{row.tool}</span>
          <span className="truncate text-fg/45">{row.arg}</span>
          <span className={row.paid ? "font-medium text-[hsl(var(--hue-green))]" : "text-fg/45"}>
            {row.result}
          </span>
        </div>
      ))}
    </div>
  );
}

function Answer() {
  return (
    <div className="seq mt-6 leading-relaxed" style={seq(2700)}>
      <p className={`${serif.className} text-[16.5px]`}>
        One thing has to be fixed before you ship: the new upload route trusts
        the client&rsquo;s Content-Type header, so a script could be stored as
        an image. All 148 kernel tests pass on an H100, but{" "}
        <span className="client-mono text-[14px]">fused_softmax</span> is 9%
        slower than in v2.2, because it now reads its rows by column.
      </p>
      <div className="mt-4 flex max-w-[520px] items-center gap-3.5 rounded-2xl border border-fg/10 bg-bg/70 px-4 py-3">
        <span className="flex size-10 items-center justify-center rounded-xl bg-fg/[0.06]">
          <Wrench className="size-5 text-fg/60" strokeWidth={1.75} />
        </span>
        <span className="min-w-0 flex-1 leading-tight">
          <span className="block font-medium">2 fixes ready</span>
          <span className="block truncate client-mono text-[12px] text-fg/50">
            app/api/upload/route.ts, kernels/softmax.cu
          </span>
        </span>
        <span className="text-[13px] font-medium text-[hsl(var(--hue-blue))]">Review</span>
      </div>
      <p className={`${serif.className} mt-4 text-[16.5px]`}>Shall I push both fixes to the branch?</p>
    </div>
  );
}

function Composer() {
  return (
    <div className="mx-auto w-full max-w-[760px] px-6 pb-6">
      <div className="flex items-center gap-3 rounded-3xl border border-fg/10 bg-bg/80 py-3 pr-3 pl-5 shadow-[0_1px_2px_rgb(0_0_0/0.04)]">
        <Plus className="size-5 text-fg/45" />
        <span className="flex-1 text-fg/40">Reply</span>
        <span className="flex size-8 items-center justify-center rounded-full bg-fg/15 text-bg">
          <ArrowUp className="size-[18px]" strokeWidth={2.25} />
        </span>
      </div>
    </div>
  );
}

function seq(ms: number): CSSProperties {
  return { "--seq": `${ms}ms` } as CSSProperties;
}
