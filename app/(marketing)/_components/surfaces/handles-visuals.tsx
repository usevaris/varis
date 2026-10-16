import { Check, Search } from "lucide-react";

/**
 * The pictures in the "what Varis handles" tiles. Each is a real surface:
 * the search result an agent gets back, the request a provider receives,
 * the consent sheet a person approves, and the transactions an owner sees.
 */

/* -------------------------------------------------------------------------- */
/* Discovery                                                                  */
/* -------------------------------------------------------------------------- */

// What Amaka's agent saw when it searched (see assistant-window.tsx).
const RESULTS = [
  { slug: "fx-rates", provider: "Northwind Labs", line: "Live rates for 160 currencies", price: "$0.01" },
  { slug: "fx-history", provider: "Northwind Labs", line: "Daily closes back to 1999", price: "$0.03" },
  { slug: "rates-lite", provider: "Kola Data", line: "Major currencies, hourly", price: "Free" },
];

export function SearchResults() {
  return (
    <div aria-hidden className="glass w-full rounded-[24px] p-3">
      <div className="flex items-center gap-2.5 rounded-[14px] bg-bg/70 px-3.5 py-2.5 text-[13.5px]">
        <Search className="size-4 text-fg/45" />
        <span>exchange rates</span>
        <span className="ml-auto font-mono text-[11px] text-fg/40">search_services</span>
      </div>
      <ul className="mt-1.5">
        {RESULTS.map((result, i) => (
          <li
            key={result.slug}
            className={`flex items-center justify-between gap-3 rounded-[12px] px-3.5 py-2.5 ${i === 0 ? "bg-[hsl(var(--hue-blue)/0.12)]" : ""}`}
          >
            <span className="min-w-0">
              <span className="block truncate">
                <span className="font-mono text-[12.5px] font-medium">{result.slug}</span>
                <span className="text-[11.5px] text-fg/45"> · {result.provider}</span>
              </span>
              <span className="block truncate text-[12px] text-fg/55">{result.line}</span>
            </span>
            <span className="shrink-0 text-[12.5px] font-medium tabular-nums">{result.price}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Signing                                                                    */
/* -------------------------------------------------------------------------- */

// The headers the gateway adds (lib/crypto/signing.ts and the invoke
// route's X-Varis-Request-Id).
const HEADERS: [string, string][] = [
  ["Host", "api.northwind.dev"],
  ["X-Varis-Request-Id", "var_req_3f9c2a71-0d4e-4b8a-9e15-6c2f7a0b1d38"],
  ["X-Varis-Timestamp", "1792413261"],
  ["X-Varis-Key-Id", "k1"],
  ["X-Varis-Signature", "mQx7Hc2+R0pV8yLk3nWd9sTq1aBfE6uZoJ4iG5hNcY0vKr…"],
];

export function SignedRequest() {
  return (
    <div aria-hidden className="terminal w-full rounded-[18px] p-5 font-mono text-[11.5px] leading-[1.8] sm:text-[12.5px]">
      <p className="truncate">
        <span className="text-[#ff9f0a]">GET</span>{" "}
        <span className="text-white">/rates?base=EUR&amp;symbols=NGN</span>{" "}
        <span className="text-white/40">HTTP/1.1</span>
      </p>
      {HEADERS.map(([name, value]) => (
        <p key={name} className="truncate">
          <span className={name === "Host" ? "text-white/45" : "text-[#64d2ff]"}>{name}</span>
          <span className="text-white/40">: </span>
          <span className={name === "X-Varis-Signature" ? "text-[#bf5af2]" : "text-white/80"}>
            {value}
          </span>
        </p>
      ))}
      <p className="mt-3 border-t border-white/10 pt-3 text-white/45">
        <span className="text-[#bf5af2]">await</span>{" "}
        <span className="text-white">varis.verifyRequest</span>(request){" "}
        <span className="text-white/35">{"// "}</span>
        <span className="text-[#32d74b]">true</span>
      </p>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Spend limits: the real consent sheet's presets                             */
/* -------------------------------------------------------------------------- */

const PRESETS = [
  { label: "Light", perCall: "$0.10", daily: "$2.00" },
  { label: "Standard", perCall: "$0.50", daily: "$10.00", chosen: true },
  { label: "Heavy", perCall: "$2.00", daily: "$50.00" },
];

export function ConsentSheet() {
  return (
    <div aria-hidden className="glass w-full max-w-[360px] rounded-[28px] p-5 sm:p-6">
      <p className="text-center text-[17px] font-medium tracking-[-0.015em]">
        Connect Claude to Varis
      </p>
      <p className="mt-1 text-center text-[12.5px] text-fg/55">
        Set what it may spend from Okoro Trading&rsquo;s balance.
      </p>
      <div className="mt-5 space-y-2">
        {PRESETS.map((preset) => (
          <div
            key={preset.label}
            className={`flex items-center justify-between rounded-[14px] px-3.5 py-2.5 ${preset.chosen ? "bg-bg/80 shadow-[0_0_0_1.5px_hsl(var(--hue-blue))]" : "bg-bg/40 shadow-[inset_0_0_0_0.5px_rgb(0_0_0/0.08)]"}`}
          >
            <span className="flex items-center gap-2.5">
              <span
                className={`flex size-4 items-center justify-center rounded-full ${preset.chosen ? "bg-[hsl(var(--hue-blue))] text-white" : "shadow-[inset_0_0_0_1px_rgb(0_0_0/0.2)]"}`}
              >
                {preset.chosen && <Check className="size-2.5" strokeWidth={3.5} />}
              </span>
              <span className="text-[13.5px] font-medium">{preset.label}</span>
            </span>
            <span className="text-right text-[12px] leading-tight text-fg/60 tabular-nums">
              {preset.perCall} a call
              <br />
              {preset.daily} a day
            </span>
          </div>
        ))}
      </div>
      <div className="mt-5 grid grid-cols-2 gap-2 text-[13.5px] font-medium">
        <span className="rounded-full bg-fg/[0.08] py-2.5 text-center">Deny</span>
        <span className="rounded-full bg-fg py-2.5 text-center text-bg">Approve</span>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Failures release the hold: the dashboard's transaction rows                */
/* -------------------------------------------------------------------------- */

// Okoro Trading's side of the afternoon: what its invoicing agent bought,
// named by service as the dashboard's transactions are. One transcription
// service timed out, its hold was released, and the agent used another.
const TRANSACTIONS = [
  { service: "FX rates", amount: "-$0.01", status: "Settled", time: "2:41 PM" },
  { service: "PDF to Markdown", amount: "-$0.02", status: "Settled", time: "2:40 PM" },
  { service: "Currency briefs", amount: "-$0.25", status: "Settled", time: "2:38 PM" },
  { service: "Transcribe", amount: "-$0.05", status: "Settled", time: "2:37 PM" },
  { service: "Voice notes", amount: "-$0.05", status: "Failed · released", time: "2:36 PM", note: "Provider timed out" },
];

export function TransactionList() {
  return (
    <div aria-hidden className="glass w-full rounded-[24px] p-2">
      <p className="px-3.5 pt-2.5 pb-2 text-[13px] font-medium">Transactions</p>
      <ul>
        {TRANSACTIONS.map((row) => {
          const released = row.status !== "Settled";
          return (
            <li
              key={row.time}
              className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-[14px] px-3.5 py-2.5 ${released ? "bg-bg/70" : ""}`}
            >
              <span className="min-w-0">
                <span className="block truncate text-[13px] font-medium">{row.service}</span>
                <span className="block truncate text-[12px] text-fg/50">
                  {row.note ?? "Invoicing agent"} · {row.time}
                </span>
              </span>
              <span className="text-right">
                <span className={`block text-[13px] font-medium tabular-nums ${released ? "text-fg/40 line-through" : ""}`}>
                  {row.amount}
                </span>
                <span
                  className={`mt-0.5 inline-block rounded-full px-2 py-px text-[10.5px] font-medium ${released ? "bg-fg/[0.08] text-fg/60" : "bg-[hsl(var(--hue-green)/0.14)] text-[hsl(var(--hue-green))]"}`}
                >
                  {row.status}
                </span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
