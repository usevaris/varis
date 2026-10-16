import { ArrowUp, ChevronDown, FileText, PanelLeft, Plus, SquarePen } from "lucide-react";
import { AppWindow } from "./window";

/**
 * The hero's picture: an AI assistant, mid-conversation, that has just
 * found and paid for a service through Varis. The tool calls are the MCP
 * server's real tool names. The assistant is a generic chat app, not any
 * one product.
 */
export function AssistantWindow({ className = "" }: { className?: string }) {
  return (
    <AppWindow
      label="An AI assistant uses Varis to find and pay for a PDF conversion service, then answers the user's question."
      title="Acme 10-K risks"
      className={className}
      bodyClassName="flex"
    >
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="fade-out-bottom min-h-0 flex-1 overflow-hidden px-5 pt-6 sm:px-8">
          <UserMessage />
          <ToolCalls />
          <Answer />
        </div>
        <Composer />
      </div>
    </AppWindow>
  );
}

const CONVERSATIONS = [
  { group: "Today", items: ["Acme 10-K risks", "Flights to Lisbon", "Q3 board deck outline"] },
  { group: "Yesterday", items: ["Rust lifetimes", "Pricing page copy", "Weekly groceries"] },
];

function Sidebar() {
  return (
    <div className="window-sidebar hidden w-[200px] shrink-0 flex-col px-3 py-3 md:flex">
      <div className="flex items-center justify-between px-1.5 text-fg/45">
        <PanelLeft className="size-4" strokeWidth={1.75} />
        <SquarePen className="size-4" strokeWidth={1.75} />
      </div>
      {CONVERSATIONS.map(({ group, items }) => (
        <div key={group} className="mt-5">
          <p className="px-2 text-[11px] font-medium text-fg/40">{group}</p>
          <ul className="mt-1.5 space-y-0.5">
            {items.map((item, i) => (
              <li
                key={item}
                className={`truncate rounded-md px-2 py-1.5 text-[12.5px] ${group === "Today" && i === 0 ? "bg-fg/[0.07] font-medium text-fg" : "text-fg/65"}`}
              >
                {item}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

function UserMessage() {
  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex items-center gap-2.5 rounded-xl border border-fg/10 bg-bg/70 py-2 pr-4 pl-2.5">
        <span className="flex size-8 items-center justify-center rounded-lg bg-[#e5483f] text-white">
          <FileText className="size-4" strokeWidth={2} />
        </span>
        <span className="leading-tight">
          <span className="block text-[12.5px] font-medium">acme-10k-2026.pdf</span>
          <span className="block text-[11px] text-fg/45">PDF · 4.2 MB</span>
        </span>
      </div>
      <p className="max-w-[85%] rounded-2xl rounded-br-md bg-fg/[0.07] px-4 py-2.5 text-[14px] leading-snug">
        Pull out the main risk factors and summarise them in five bullets.
      </p>
    </div>
  );
}

function ToolCalls() {
  return (
    <div className="seq mt-6 max-w-[440px] rounded-xl border border-fg/10 bg-bg/60 text-[12.5px]" style={{ "--seq": "500ms" } as React.CSSProperties}>
      <div className="flex items-center gap-2 border-b border-fg/[0.08] px-3.5 py-2.5">
        <span className="flex size-5 items-center justify-center rounded-md bg-fg text-[11px] font-bold text-bg">
          v
        </span>
        <span className="font-medium">Varis</span>
        <span className="text-fg/40">2 tools used</span>
        <ChevronDown className="ml-auto size-3.5 text-fg/35" />
      </div>
      <ToolRow delay={900} tool="search_services" arg={`"pdf to markdown"`} result="3 results" />
      <ToolRow delay={1300} tool="invoke_service" arg="pdf-to-markdown" result="$0.02 · 1.4 s" paid />
    </div>
  );
}

function ToolRow({
  tool,
  arg,
  result,
  paid = false,
  delay,
}: {
  tool: string;
  arg: string;
  result: string;
  paid?: boolean;
  delay: number;
}) {
  return (
    <div
      className="seq grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-3.5 py-2 font-mono text-[11.5px]"
      style={{ "--seq": `${delay}ms` } as React.CSSProperties}
    >
      <span className="text-fg/80">{tool}</span>
      <span className="truncate text-fg/45">{arg}</span>
      <span className={paid ? "font-medium text-[hsl(var(--hue-green))]" : "text-fg/45"}>
        {result}
      </span>
    </div>
  );
}

const RISKS = [
  ["Customer concentration.", "Its three largest customers make up 41% of revenue."],
  ["Single-source parts.", "Two key components come from one supplier."],
  ["Refinancing.", "$1.2 billion of floating-rate debt reprices in 2027."],
  ["Regulation.", "New EU data rules could delay two product launches."],
  ["Currency.", "38% of sales are billed outside the US."],
];

function Answer() {
  return (
    <div className="seq mt-5 text-[14px] leading-relaxed" style={{ "--seq": "1800ms" } as React.CSSProperties}>
      <p>Acme lists 23 risk factors. These five carry the most weight:</p>
      <ol className="mt-2.5 space-y-1.5">
        {RISKS.map(([lead, rest], i) => (
          <li key={lead} className="flex gap-2.5">
            <span className="text-fg/40 tabular-nums">{i + 1}.</span>
            <span>
              <span className="font-medium">{lead}</span>{" "}
              <span className="text-fg/70">{rest}</span>
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function Composer() {
  return (
    <div className="px-4 pb-4 sm:px-6">
      <div className="flex items-center gap-3 rounded-2xl border border-fg/10 bg-bg/80 py-2 pr-2 pl-3 shadow-[0_1px_2px_rgb(0_0_0/0.04)]">
        <Plus className="size-4 text-fg/45" />
        <span className="flex-1 text-[13.5px] text-fg/40">Ask anything</span>
        <span className="flex size-7 items-center justify-center rounded-full bg-fg/15 text-bg">
          <ArrowUp className="size-4" strokeWidth={2.25} />
        </span>
      </div>
    </div>
  );
}
