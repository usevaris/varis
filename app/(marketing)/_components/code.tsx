import type { ReactNode } from "react";

/**
 * A small highlighter for the page's code samples: TypeScript, and shell
 * commands behind a "$ " prompt. The one place this monochrome page uses
 * colour freely, so each colour names a kind of token, the way an editor
 * does, with lighter shades on a dark background.
 *
 * Each line is tokenised on its own, which is enough for short samples and
 * keeps a "//" inside a URL from turning the rest of a line into a comment.
 */

type TokenKind =
  | "comment"
  | "string"
  | "keyword"
  | "number"
  | "type"
  | "property"
  | "function"
  | "command"
  | "flag"
  | "operator";

const TOKEN_CLASSES: Record<TokenKind, string> = {
  comment: "text-fg/40 italic",
  string: "text-emerald-700 dark:text-emerald-400",
  keyword: "text-violet-600 dark:text-violet-400",
  number: "text-amber-600 dark:text-amber-400",
  type: "text-sky-600 dark:text-sky-400",
  property: "text-rose-600 dark:text-rose-300",
  function: "text-blue-600 dark:text-blue-400",
  command: "text-blue-600 dark:text-blue-400",
  flag: "text-amber-600 dark:text-amber-400",
  operator: "text-violet-600 dark:text-violet-400",
};

/**
 * A grammar is one regex whose capture groups are token kinds, in order.
 * Numbered groups, since the build targets ES2017: no named groups or
 * lookbehind.
 */
type Grammar = { pattern: RegExp; kinds: TokenKind[] };

/** Earliest match wins, so a "//" inside a string stays part of the string. */
const TYPESCRIPT: Grammar = {
  pattern: new RegExp(
    [
      /(\/\/.*$|^\s*#.*$)/,
      /("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)/,
      /(\b(?:import|from|export|const|let|var|type|interface|await|async|new|return|if|else|function)\b)/,
      /(\b\d+(?:\.\d+)?\b)/,
      /(\b(?:[A-Z]\w*|string|number|boolean|void)\b)/,
      /(\b[A-Za-z_]\w*(?=\s*:\s))/,
      /(\b[a-z_]\w*(?=\s*[(<]))/,
    ].map((part) => part.source).join("|"),
    "g",
  ),
  kinds: [
    "comment",
    "string",
    "keyword",
    "number",
    "type",
    "property",
    "function",
  ],
};

/** After the prompt: the command, then URLs, flags, and pipes. */
const SHELL: Grammar = {
  pattern: new RegExp(
    [
      /(^\S+)/,
      /(\bhttps?:\/\/\S+)/,
      /(\s--?[\w-]+)/,
      /([|&;]+)/,
    ].map((part) => part.source).join("|"),
    "g",
  ),
  kinds: ["command", "string", "flag", "operator"],
};

function tokenise(text: string, grammar: Grammar, lineKey: number): ReactNode[] {
  const { pattern, kinds } = grammar;
  const parts: ReactNode[] = [];
  let last = 0;
  let match: RegExpExecArray | null;
  pattern.lastIndex = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match[0] === "") {
      pattern.lastIndex++;
      continue;
    }
    if (match.index > last) parts.push(text.slice(last, match.index));
    const group = match.findIndex((value, i) => i > 0 && value !== undefined);
    const kind = group > 0 ? kinds[group - 1] : undefined;
    parts.push(
      <span
        key={`${lineKey}-${match.index}`}
        className={kind ? TOKEN_CLASSES[kind] : undefined}
      >
        {match[0]}
      </span>,
    );
    last = match.index + match[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

export function highlightLine(line: string, lineKey: number): ReactNode {
  // A shell prompt is punctuation, not content, and is never part of a copy.
  if (line.startsWith("$ ")) {
    return (
      <>
        <span className="text-fg/30 select-none">$ </span>
        {tokenise(line.slice(2), SHELL, lineKey)}
      </>
    );
  }
  return tokenise(line, TYPESCRIPT, lineKey);
}

export function Code({
  code,
  className = "",
}: {
  code: string;
  className?: string;
}) {
  return (
    <pre
      className={`overflow-x-auto px-5 py-2.5 font-mono text-[13.5px] leading-[1.7] text-fg/80 ${className}`}
    >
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
