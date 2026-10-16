import { highlightLine } from "./code";

/**
 * A provider's route file with the three Varis additions marked, numbered
 * to match the captions beside it: the import, the service declaration, and
 * the request check. Everything unmarked is code the developer already had.
 */
const LINES: { code: string; mark?: 1 | 2 | 3 }[] = [
  { code: `import { Varis } from "@usevaris/sdk";`, mark: 1 },
  { code: `const varis = new Varis();`, mark: 1 },
  { code: `` },
  { code: `type Weather = { high: number; low: number };` },
  { code: `` },
  { code: `varis.services.define<{ city: string }, Weather>({`, mark: 2 },
  { code: `  slug: "weather",`, mark: 2 },
  { code: `  name: "Weather",`, mark: 2 },
  { code: `  description: "Today's high and low for any city.",`, mark: 2 },
  { code: `  service_type: "data",`, mark: 2 },
  { code: `  categories: ["science"],`, mark: 2 },
  { code: `  path: "/weather",`, mark: 2 },
  { code: `  price_cents: 1,`, mark: 2 },
  { code: `});`, mark: 2 },
  { code: `` },
  { code: `export async function GET(request: Request) {` },
  { code: `  if (!(await varis.verifyRequest(request))) {`, mark: 3 },
  { code: `    return new Response("Unauthorized", { status: 401 });`, mark: 3 },
  { code: `  }`, mark: 3 },
  { code: `  const city = new URL(request.url).searchParams.get("city");` },
  { code: `  return Response.json(await forecast(city));` },
  { code: `}` },
];

export function RouteDiff() {
  return (
    <figure className="code-panel min-w-0 overflow-hidden rounded-[20px] border border-line">
      <figcaption className="flex items-center justify-between gap-3 border-b border-line px-5 py-3 font-mono text-[12.5px]">
        <span className="truncate text-fg/70">app/weather/route.ts</span>
        <span className="shrink-0 text-fg/40">3 additions</span>
      </figcaption>
      <pre className="overflow-x-auto py-4 font-mono text-[12.5px] leading-[1.75] sm:text-[13px]">
        <code className="block min-w-max">
          {LINES.map((line, i) => {
            const startsGroup = line.mark && LINES[i - 1]?.mark !== line.mark;
            return (
              <div
                key={i}
                data-mark={line.mark}
                className="diff-line grid grid-cols-[3rem_1fr] pr-6"
              >
                <span className="flex items-center justify-end pr-4 text-fg/25 select-none">
                  {startsGroup
                    ? <span className="diff-marker">{line.mark}</span>
                    : i + 1}
                </span>
                <span className="whitespace-pre text-fg/80">
                  {line.code === "" ? " " : highlightLine(line.code, i)}
                </span>
              </div>
            );
          })}
        </code>
      </pre>
    </figure>
  );
}
