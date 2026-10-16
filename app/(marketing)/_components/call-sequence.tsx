import { Reveal } from "./reveal";

/**
 * One paid call as a sequence diagram: three lanes, the messages between
 * them, and what Varis does in between. The tool names are the MCP
 * server's own, and the GET query is in the sorted order the gateway sends.
 * Requests are solid arrows and responses dashed, as convention has it.
 */

type Lane = "agent" | "varis" | "service";

type Row =
  | { from: Lane; to: Lane; label: string; note?: string; reply?: boolean }
  | { at: "varis"; label: string };

const ROWS: Row[] = [
  { from: "agent", to: "varis", label: `search_services "rates"`, note: "MCP" },
  { from: "varis", to: "agent", label: "fx-rates, $0.01 per call", reply: true },
  { from: "agent", to: "varis", label: "invoke_service fx-rates" },
  { at: "varis", label: "Check the key and its limits. Hold $0.01." },
  { from: "varis", to: "service", label: "GET /rates?base=USD&to=EUR", note: "Signed" },
  { from: "service", to: "varis", label: `200 { "EUR": 0.9214 }`, reply: true },
  { at: "varis", label: "Validate the output. Settle $0.01." },
  { from: "varis", to: "agent", label: `{ "EUR": 0.9214 }`, reply: true },
];

const LANES: { id: Lane; label: string }[] = [
  { id: "agent", label: "Agent" },
  { id: "varis", label: "Varis" },
  { id: "service", label: "Your service" },
];

const COLUMN: Record<Lane, number> = { agent: 1, varis: 2, service: 3 };

export function CallSequence() {
  return (
    <figure
      aria-label="A paid call through Varis, as a sequence diagram"
      className="code-panel relative overflow-hidden rounded-[20px] border border-line px-2 py-6 sm:px-6 sm:py-8"
    >
      {/* Lifelines, one down the middle of each lane. */}
      <div aria-hidden className="pointer-events-none absolute inset-x-2 top-16 bottom-6 grid grid-cols-3 sm:inset-x-6">
        {LANES.map((lane) => (
          <span key={lane.id} className="lifeline mx-auto w-px" />
        ))}
      </div>

      <div className="relative grid grid-cols-3">
        {LANES.map((lane) => (
          <div key={lane.id} className="flex justify-center">
            <span className="rounded-full border border-line bg-bg px-3 py-1.5 text-[12.5px] font-medium sm:px-4 sm:text-[13px]">
              {lane.label}
            </span>
          </div>
        ))}
      </div>

      <ol className="relative mt-6 space-y-3 font-mono text-[11.5px] sm:text-[12.5px]">
        {ROWS.map((row, i) => (
          <li key={i}>
            <Reveal delay={i * 90}>
              {"at" in row ? <SelfNote label={row.label} /> : <Message {...row} />}
            </Reveal>
          </li>
        ))}
      </ol>
    </figure>
  );
}

function Message({
  from,
  to,
  label,
  note,
  reply = false,
}: {
  from: Lane;
  to: Lane;
  label: string;
  note?: string;
  reply?: boolean;
}) {
  const first = Math.min(COLUMN[from], COLUMN[to]);
  const rightward = COLUMN[to] > COLUMN[from];

  return (
    <div className="grid grid-cols-3">
      <div
        className="px-1 text-center"
        style={{ gridColumn: `${first} / span 2` }}
      >
        <p className="truncate text-fg/80">
          {label}
          {note && <span className="hidden text-fg/40 sm:inline"> · {note}</span>}
        </p>
        {/* From the middle of one lane to the middle of the next. */}
        <div className="mx-[25%] mt-1.5">
          <span
            data-reply={reply}
            data-direction={rightward ? "right" : "left"}
            className="sequence-arrow block"
          />
        </div>
      </div>
    </div>
  );
}

function SelfNote({ label }: { label: string }) {
  return (
    <div className="flex justify-center py-1">
      <span className="sequence-note rounded-lg border px-3 py-1.5 text-center font-sans text-[12.5px] sm:text-[13px]">
        {label}
      </span>
    </div>
  );
}
