"use client";

import type { CSSProperties } from "react";
import { useSyncExternalStore } from "react";
import { noSubscription, visitorOs, withoutPrompts } from "./code-tabs";
import { CopyButton } from "./copy-button";

/**
 * The three commands, typed out once the terminal scrolls into view (the
 * typing is CSS, keyed off the enclosing Reveal), followed by what
 * `varis publish` prints. Windows visitors see Scoop instead of Homebrew.
 */

const SDK = "npm install @usevaris/sdk";
const BREW = ["brew install usevaris/tap/varis"];
const SCOOP = [
  "scoop bucket add varis https://github.com/usevaris/scoop-bucket",
  "scoop install varis/varis",
];
const PUBLISH = "varis publish";

const CHAR_MS = 26;
const LINE_PAUSE_MS = 380;

export function PublishTerminal() {
  const os = useSyncExternalStore(noSubscription, visitorOs, () => null);
  const commands = [SDK, ...(os === "windows" ? SCOOP : BREW), PUBLISH];

  // Each command starts once the one before has finished typing.
  let at = 200;
  const typed = commands.map((command) => {
    const start = at;
    at += command.length * CHAR_MS + LINE_PAUSE_MS;
    return { command, start };
  });

  return (
    <figure className="code-panel min-w-0 overflow-hidden rounded-[20px] border border-line">
      <figcaption className="flex items-center justify-between gap-3 border-b border-line py-2 pr-2 pl-5 font-mono text-[12.5px]">
        <span className="text-fg/70">Terminal</span>
        <CopyButton text={withoutPrompts(commands.map((c) => `$ ${c}`).join("\n"))} />
      </figcaption>
      <pre className="overflow-x-auto px-5 py-4 font-mono text-[12.5px] leading-[1.75] sm:text-[13px]">
        <code className="block min-w-max">
          {typed.map(({ command, start }) => (
            <div key={command} className="whitespace-pre">
              <span className="text-fg/30 select-none">$ </span>
              <span
                className="type-line"
                style={{
                  "--chars": command.length,
                  "--type-delay": `${start}ms`,
                  "--type-duration": `${command.length * CHAR_MS}ms`,
                } as CSSProperties}
              >
                {command}
              </span>
            </div>
          ))}
          <div
            className="type-out"
            style={{ "--type-delay": `${at}ms` } as CSSProperties}
          >
            <div className="whitespace-pre">
              <span className="trace-check">✓ weather  created</span>
              <span className="text-fg/40"> (var_srvc_8Kq2…)</span>
            </div>
            <div className="whitespace-pre"> </div>
            <div className="whitespace-pre text-fg/80">1 service: 1 created.</div>
          </div>
        </code>
      </pre>
    </figure>
  );
}
