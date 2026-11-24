import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Code } from "./code";

/** The text of every token of this kind, in order. */
function tokens(code: string, kind: string): string[] {
  const html = renderToStaticMarkup(createElement(Code, { code }));
  const pattern = new RegExp(`<span class="[^"]*" data-token="${kind}">([^<]*)</span>`, "g");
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

  it("marks TypeScript tokens by kind", () => {
    expect(tokens(sdk, "comment")).toEqual([
      "// npm install @usevaris/sdk",
    ]);
    expect(tokens(sdk, "keyword")).toEqual(["import", "from"]);
    expect(tokens(sdk, "string")).toEqual([
      '"@usevaris/sdk"',
      '"weather"',
    ]);
    expect(tokens(sdk, "type")).toEqual(["Varis", "string", "Weather"]);
    expect(tokens(sdk, "property")).toEqual(["city", "slug", "price_cents"]);
    expect(tokens(sdk, "function")).toEqual(["define"]);
    expect(tokens(sdk, "number")).toEqual(["3"]);
  });

  it("marks a shell command, its URL, and its flags", () => {
    const shell =
      "$ curl -fsSL https://raw.githubusercontent.com/usevaris/varis-cli/main/install.sh | sh";
    expect(tokens(shell, "command")).toEqual(["curl"]);
    expect(tokens(shell, "flag")).toEqual([" -fsSL"]);
    expect(tokens(shell, "string")).toEqual([
      "https://raw.githubusercontent.com/usevaris/varis-cli/main/install.sh",
    ]);
    expect(tokens(shell, "operator")).toEqual(["|"]);
  });

  it("keeps the prompt out of the tokens, and unselectable", () => {
    const html = renderToStaticMarkup(
      createElement(Code, { code: "$ brew install usevaris/tap/varis" }),
    );
    expect(html).toContain('<span class="text-fg/30 select-none">$ </span>');
    expect(tokens("$ brew install usevaris/tap/varis", "command"))
      .toEqual(["brew"]);
  });
});
