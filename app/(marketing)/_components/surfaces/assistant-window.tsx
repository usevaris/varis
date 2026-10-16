import type { CSSProperties } from "react";
import { ArrowUp, ChevronDown, FileText, PanelLeft, Plus, SquarePen } from "lucide-react";
import { Screen } from "./screen";

/**
 * The hero's picture, and the start of the page's story. Amaka runs Okoro
 * Trading, a hibiscus exporter in Lagos. Her assistant reads a purchase
 * order from Van Dijk Foods in Rotterdam, buys today's euro rate from
 * Northwind Labs' fx-rates service through Varis, and drafts the invoice.
 *
 * Every number agrees with the rest of the page: 400 litres at €6.00 is
 * €2,400.00, and at ₦1,673.60 to the euro that is ₦4,016,640. The tool calls
 * are the Varis MCP server's real tool names. The app itself is a generic
 * chat client, not any one product.
 */
export function AssistantWindow({ className = "" }: { className?: string }) {
  return (
    <Screen
      label="An AI assistant reads a purchase order, buys today's euro to naira rate through Varis, and drafts an invoice for €2,400."
      focus={{ x: 668, y: 430 }}
      minScale={0.68}
      className={className}
    >
      <div className="flex h-full text-[15px]">
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="window-rule flex h-[52px] shrink-0 items-center justify-center gap-1.5 text-[14px] font-medium">
            Invoice for Van Dijk Foods
            <ChevronDown className="size-3.5 text-fg/40" />
          </div>
          <div className="fade-out-bottom min-h-0 flex-1 overflow-hidden">
            <div className="mx-auto max-w-[740px] px-6 pt-7">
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
  {
    group: "Today",
    items: ["Invoice for Van Dijk Foods", "Shipping quote to Rotterdam", "Q4 cash flow"],
  },
  {
    group: "Yesterday",
    items: ["Customs forms for hibiscus", "Supplier contract review", "Trade fair in Accra"],
  },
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
        <span className="flex size-7 items-center justify-center rounded-full bg-[hsl(var(--hue-amber))] text-[12px] text-white">
          A
        </span>
        Amaka Okoro
      </p>
    </div>
  );
}

function UserMessage() {
  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex items-center gap-3 rounded-2xl border border-fg/10 bg-bg/70 py-2.5 pr-5 pl-3">
        <span className="flex size-9 items-center justify-center rounded-lg bg-[#e5483f] text-white">
          <FileText className="size-[18px]" strokeWidth={2} />
        </span>
        <span className="leading-tight">
          <span className="block text-[13.5px] font-medium">PO-4471 Van Dijk Foods.pdf</span>
          <span className="block text-[12px] text-fg/45">PDF · 1.8 MB</span>
        </span>
      </div>
      <p className="max-w-[78%] rounded-3xl rounded-br-lg bg-fg/[0.07] px-5 py-3 leading-snug">
        Draft the invoice for this order in euros, and tell me what it comes
        to in naira at today&rsquo;s rate.
      </p>
    </div>
  );
}

const TOOLS = [
  { tool: "search_services", arg: `"exchange rates"`, result: "3 results" },
  { tool: "invoke_service", arg: "pdf-to-markdown", result: "$0.02 · 1.4 s", paid: true },
  { tool: "invoke_service", arg: "fx-rates", result: "$0.01 · 142 ms", paid: true },
];

function ToolCalls() {
  return (
    <div
      className="seq mt-7 max-w-[500px] rounded-2xl border border-fg/10 bg-bg/60 text-[13.5px]"
      style={seq(500)}
    >
      <div className="flex items-center gap-2.5 border-b border-fg/[0.08] px-4 py-3">
        <span className="flex size-[22px] items-center justify-center rounded-md bg-fg text-[12px] font-bold text-bg">
          v
        </span>
        <span className="font-medium">Varis</span>
        <span className="text-fg/40">3 tools used</span>
        <ChevronDown className="ml-auto size-4 text-fg/35" />
      </div>
      {TOOLS.map((row, i) => (
        <div
          key={row.arg}
          className="seq grid grid-cols-[132px_minmax(0,1fr)_auto] items-center gap-3 px-4 py-2.5 font-mono text-[12.5px]"
          style={seq(800 + i * 400)}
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
    <div className="seq mt-6 leading-relaxed" style={seq(2200)}>
      <p>
        Van Dijk Foods ordered 400 litres of hibiscus extract at €6.00 a litre,
        so the invoice comes to <span className="font-semibold">€2,400.00</span>.
        At today&rsquo;s rate of ₦1,673.60 to the euro, that&rsquo;s{" "}
        <span className="font-semibold">₦4,016,640</span>.
      </p>
      <div className="mt-4 flex max-w-[500px] items-center gap-3.5 rounded-2xl border border-fg/10 bg-bg/70 px-4 py-3">
        <span className="flex size-10 items-center justify-center rounded-xl bg-fg/[0.06]">
          <FileText className="size-5 text-fg/60" strokeWidth={1.75} />
        </span>
        <span className="min-w-0 flex-1 leading-tight">
          <span className="block font-medium">Invoice INV-0192</span>
          <span className="block text-[13px] text-fg/50">Van Dijk Foods · Due November 15</span>
        </span>
        <span className="font-medium tabular-nums">€2,400.00</span>
      </div>
      <p className="mt-4">Shall I send it to Van Dijk Foods?</p>
    </div>
  );
}

function Composer() {
  return (
    <div className="mx-auto w-full max-w-[740px] px-6 pb-6">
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
