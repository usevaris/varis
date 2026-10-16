import { ChevronDown, ChevronRight, FileCode2, FileJson, Folder } from "lucide-react";
import { highlightLine } from "../code";
import { AppWindow } from "./window";

/**
 * A code editor open on a provider's route file. The three Varis additions
 * carry a source-control gutter mark, as an editor shows lines added since
 * the last commit; everything else was already there.
 */
const LINES: { code: string; added?: boolean }[] = [
  { code: `import { Varis } from "@usevaris/sdk";`, added: true },
  { code: `import { forecast } from "@/lib/weather";` },
  { code: `` },
  { code: `const varis = new Varis();`, added: true },
  { code: `` },
  { code: `varis.services.define<{ city: string }, Forecast>({`, added: true },
  { code: `  slug: "weather",`, added: true },
  { code: `  name: "Weather",`, added: true },
  { code: `  description: "Today's high and low for any city.",`, added: true },
  { code: `  service_type: "data",`, added: true },
  { code: `  categories: ["science"],`, added: true },
  { code: `  path: "/weather",`, added: true },
  { code: `  price_cents: 1,`, added: true },
  { code: `});`, added: true },
  { code: `` },
  { code: `export async function GET(request: Request) {` },
  { code: `  if (!(await varis.verifyRequest(request))) {`, added: true },
  { code: `    return new Response("Unauthorized", { status: 401 });`, added: true },
  { code: `  }`, added: true },
  { code: `  const city = new URL(request.url).searchParams.get("city");` },
  { code: `  return Response.json(await forecast(city));` },
  { code: `}` },
];

const TREE = [
  { depth: 0, name: "weather-api", folder: true, open: true },
  { depth: 1, name: "app", folder: true, open: true },
  { depth: 2, name: "weather", folder: true, open: true },
  { depth: 3, name: "route.ts", active: true },
  { depth: 1, name: "lib", folder: true },
  { depth: 1, name: "package.json", json: true },
  { depth: 1, name: "varis.json", json: true },
];

export function EditorWindow({ className = "" }: { className?: string }) {
  return (
    <AppWindow
      label="A route file with three Varis additions: the import, the service declaration, and the request check."
      title="route.ts — weather-api"
      className={className}
      bodyClassName="flex"
    >
      <div className="window-sidebar hidden w-[190px] shrink-0 py-3 text-[12.5px] lg:block">
        <p className="px-4 pb-2 text-[10.5px] font-semibold tracking-[0.06em] text-fg/40 uppercase">
          Explorer
        </p>
        {TREE.map((item) => (
          <p
            key={item.name}
            style={{ paddingLeft: 12 + item.depth * 12 }}
            className={`flex items-center gap-1.5 py-[3px] pr-3 ${item.active ? "bg-[hsl(var(--hue-blue)/0.14)] text-fg" : "text-fg/70"}`}
          >
            {item.folder
              ? item.open
                ? <ChevronDown className="size-3 shrink-0 text-fg/40" />
                : <ChevronRight className="size-3 shrink-0 text-fg/40" />
              : <span className="w-3 shrink-0" />}
            {item.folder
              ? <Folder className="size-3.5 shrink-0 text-[hsl(var(--hue-blue))]" strokeWidth={1.75} />
              : item.json
              ? <FileJson className="size-3.5 shrink-0 text-[hsl(var(--hue-amber))]" strokeWidth={1.75} />
              : <FileCode2 className="size-3.5 shrink-0 text-[hsl(var(--hue-blue))]" strokeWidth={1.75} />}
            <span className="truncate">{item.name}</span>
          </p>
        ))}
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="window-rule flex h-9 shrink-0 items-end gap-px px-2">
          <span className="flex h-8 items-center gap-1.5 rounded-t-lg bg-fg/[0.05] px-3 text-[12px]">
            <FileCode2 className="size-3.5 text-[hsl(var(--hue-blue))]" strokeWidth={1.75} />
            route.ts
            <span className="ml-1 size-1.5 rounded-full bg-fg/40" />
          </span>
        </div>
        <pre className="min-h-0 flex-1 overflow-hidden py-3 font-mono text-[12px] leading-[1.7] sm:text-[12.5px]">
          <code className="block">
            {LINES.map((line, i) => (
              <div key={i} className="flex">
                <span className="w-10 shrink-0 pr-3 text-right text-fg/25 tabular-nums select-none">
                  {i + 1}
                </span>
                <span
                  className={`mr-3 w-[3px] shrink-0 ${line.added ? "bg-[hsl(var(--hue-green))]" : ""}`}
                />
                <span className="whitespace-pre text-fg/85">
                  {line.code === "" ? " " : highlightLine(line.code, i)}
                </span>
              </div>
            ))}
          </code>
        </pre>
      </div>
    </AppWindow>
  );
}
