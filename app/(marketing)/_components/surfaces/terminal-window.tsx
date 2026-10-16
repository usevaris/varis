import type { CSSProperties } from "react";
import { AppWindow } from "./window";

/**
 * Terminal running `varis publish`, with the CLI's real output: the build
 * line, the service list, the per-service result, and the summary. The
 * command types itself out once the window scrolls into view, then the
 * output arrives.
 */
const COMMAND = "varis publish";
const TYPE_START_MS = 900;
const CHAR_MS = 55;
const OUTPUT_MS = TYPE_START_MS + COMMAND.length * CHAR_MS + 450;

const OUTPUT: { text: React.ReactNode; gap: number }[] = [
  { text: <span className="text-[#32d74b]">✓ Built varis.json: 1 service.</span>, gap: 0 },
  { text: <span className="text-white/80">{"  "}weather</span>, gap: 120 },
  { text: " ", gap: 700 },
  {
    text: (
      <>
        <span className="text-[#32d74b]">✓ weather  created</span>
        <span className="text-white/40"> (var_srvc_7Hq2Lk9x)</span>
      </>
    ),
    gap: 900,
  },
  { text: " ", gap: 900 },
  { text: <span className="text-[#32d74b]">✓ 1 service: 1 created.</span>, gap: 1000 },
];

// When each output line arrives: after the one before, by its gap.
const ARRIVALS = OUTPUT.reduce<number[]>(
  (times, line) => [...times, (times.at(-1) ?? OUTPUT_MS) + line.gap],
  [],
);
const PROMPT_MS = ARRIVALS[ARRIVALS.length - 1] + 300;

export function TerminalWindow({ className = "" }: { className?: string }) {
  return (
    <AppWindow
      terminal
      label="Terminal running varis publish: the service is built and created."
      title="weather-api — zsh"
      className={className}
    >
      <pre className="px-4 pt-2 pb-4 font-mono text-[12px] leading-[1.75] sm:text-[12.5px]">
        <code className="block">
          <div className="whitespace-pre">
            <Prompt />
            <span
              className="type-line text-white"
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
            <div key={i} className="seq whitespace-pre" style={{ "--seq": `${ARRIVALS[i]}ms` } as CSSProperties}>
              {line.text}
            </div>
          ))}
          <div className="seq whitespace-pre" style={{ "--seq": `${PROMPT_MS}ms` } as CSSProperties}>
            <Prompt />
            <span className="caret inline-block h-[1.1em] w-[0.6em] translate-y-[0.2em] bg-white/75" />
          </div>
        </code>
      </pre>
    </AppWindow>
  );
}

function Prompt() {
  return (
    <span className="select-none">
      <span className="text-[#64d2ff]">~/weather-api</span>
      <span className="text-white/50"> % </span>
    </span>
  );
}
