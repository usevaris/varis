import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Code } from "./code";

/** The text of every span with this colour class, in order. */
function tokens(code: string, colour: string): string[] {
  const html = renderToStaticMarkup(createElement(Code, { code }));
  const pattern = new RegExp(`<span class="${colour}[^"]*">([^<]*)</span>`, "g");
  return [...html.matchAll(pattern)].map((match) =>
    match[1].replace(/&quot;/g, '"').replace(/&lt;/g, "<")
  );
}

describe("Code highlighting", () => {
  const sdk = `// npm install @usevaris/sdk
import { Varis } from "@usevaris/sdk";

varis.services.define<{ city: string }, Weather>({
  slug: "weather",
  price_cents: 3,
});`;

  it("colours TypeScript by kind", () => {
    expect(tokens(sdk, "text-fg/40 italic")).toEqual([
      "// npm install @usevaris/sdk",
    ]);
    expect(tokens(sdk, "text-violet-600")).toEqual(["import", "from"]);
    expect(tokens(sdk, "text-emerald-700")).toEqual([
      '"@usevaris/sdk"',
      '"weather"',
    ]);
    expect(tokens(sdk, "text-sky-600")).toEqual(["Varis", "string", "Weather"]);
    expect(tokens(sdk, "text-rose-600")).toEqual(["city", "slug", "price_cents"]);
    expect(tokens(sdk, "text-blue-600")).toEqual(["define"]);
    expect(tokens(sdk, "text-amber-600")).toEqual(["3"]);
  });

  it("colours a shell command, its URL, and its flags", () => {
    const shell =
      "$ curl -fsSL https://raw.githubusercontent.com/usevaris/varis-cli/main/install.sh | sh";
    expect(tokens(shell, "text-blue-600")).toEqual(["curl"]);
    expect(tokens(shell, "text-amber-600")).toEqual([" -fsSL"]);
    expect(tokens(shell, "text-emerald-700")).toEqual([
      "https://raw.githubusercontent.com/usevaris/varis-cli/main/install.sh",
    ]);
    expect(tokens(shell, "text-violet-600")).toEqual(["|"]);
  });

  it("keeps the prompt out of the colours, and unselectable", () => {
    const html = renderToStaticMarkup(
      createElement(Code, { code: "$ brew install usevaris/tap/varis" }),
    );
    expect(html).toContain('<span class="text-fg/30 select-none">$ </span>');
    expect(tokens("$ brew install usevaris/tap/varis", "text-blue-600"))
      .toEqual(["brew"]);
  });
});
