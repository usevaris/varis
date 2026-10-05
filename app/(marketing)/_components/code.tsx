import type { ReactNode } from "react";
import { CopyButton } from "./copy-button";

/**
 * Four token classes, all greys. Colour is not carrying meaning here: weight
 * is. Keys and commands sit at full strength, values step back, comments
 * nearly disappear.
 *
 * Each line is tokenised on its own, so a comment marker only counts when it
 * opens the line. Otherwise the `//` in a URL turns the rest of a curl command
 * into a comment.
 */
const TOKENS =
  /(^\s*(?:#|\/\/).*$)|("(?:[^"\\]|\\.)*"(?=\s*:))|("(?:[^"\\]|\\.)*")|(-?\b\d+(?:\.\d+)?\b)/g;

function highlightLine(line: string, lineKey: number): ReactNode {
  // A shell prompt is punctuation, not content, and is never part of a copy.
  const prompt = line.startsWith("$ ");
  const body = prompt ? line.slice(2) : line;

  const parts: ReactNode[] = [];
  let last = 0;
  let match: RegExpExecArray | null;
  TOKENS.lastIndex = 0;

  while ((match = TOKENS.exec(body)) !== null) {
    if (match.index > last) parts.push(body.slice(last, match.index));

    const [text, comment, key, string, number] = match;
    const className = comment
      ? "text-fg/35 italic"
      : key
      ? "text-fg"
      : string
      ? "text-fg/60"
      : number
      ? "text-fg/60"
      : undefined;

    parts.push(
      <span key={`${lineKey}-${match.index}`} className={className}>
        {text}
      </span>,
    );
    last = match.index + text.length;
  }
  if (last < body.length) parts.push(body.slice(last));

  return (
    <>
      {prompt && <span className="text-fg/25 select-none">$ </span>}
      {parts}
    </>
  );
}

export function Code({ code }: { code: string }) {
  return (
    <pre className="overflow-x-auto px-5 py-5 font-mono text-[13.5px] leading-[1.7] text-fg/80">
      <code>
        {code.split("\n").map((line, i) => (
          <div key={i} className="whitespace-pre">
            {line === "" ? " " : highlightLine(line, i)}
          </div>
        ))}
      </code>
    </pre>
  );
}

/**
 * A code sample that sits in a grid cell rather than floating on it: square
 * corners, a hairline header (or none, when quiet), no shadow, no window
 * chrome.
 */
export function CodePane({
  title,
  status,
  code,
  copy = true,
  quiet = false,
  className = "",
}: {
  title: string;
  status?: string;
  code: string;
  copy?: boolean;
  /** No rule under the header, for panes stacked in one tinted column. */
  quiet?: boolean;
  className?: string;
}) {
  return (
    <div className={`flex min-w-0 flex-col ${className}`}>
      <div
        className={`flex items-center justify-between gap-4 px-5 ${
          quiet ? "pt-1" : "border-b border-line py-3"
        }`}
      >
        <span className="truncate font-mono text-[11px] tracking-[0.14em] text-fg/45 uppercase">
          {title}
        </span>
        <span className="flex shrink-0 items-center gap-3">
          {status && (
            <span className="flex items-center gap-1.5 font-mono text-[11px] text-fg/45">
              <span className="h-1.5 w-1.5 rounded-full bg-fg/30" />
              {status}
            </span>
          )}
          {copy && <CopyButton text={code} />}
        </span>
      </div>
      <Code code={code} />
    </div>
  );
}
