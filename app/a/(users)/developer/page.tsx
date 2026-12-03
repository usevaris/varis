import { StickyHeaderHeight } from "@/app/_shared/components/sticky-header-height";
import { COMMUNITY_URL, DOCS_PATH } from "@/lib/constants";
import { Section } from "../dashboard/_components/stat-card";
import { InstallCard } from "./_components/install-card";
import { LinkCard } from "./_components/link-card";

// Everything a developer needs to build on Varis, in one place: the SDKs,
// the CLI, the docs, and where to ask for help. Every link opens in a new
// tab. The install commands match the docs' own (cli/install,
// sdks/typescript).

const CLI_INSTALLS = [
  { id: "macos", label: "macOS", commands: ["brew install usevaris/tap/varis"] },
  { id: "linux", label: "Linux", commands: ["brew install usevaris/tap/varis"] },
  {
    id: "windows",
    label: "Windows",
    commands: [
      "scoop bucket add varis https://github.com/usevaris/scoop-bucket",
      "scoop install varis/varis",
    ],
  },
];

export default function DeveloperPage() {
  return (
    <div className="px-6 pb-16 h-full overflow-y-auto flex flex-col">
      <div className="py-3 sticky top-0 bg-bg z-50 flex items-center justify-between">
        <StickyHeaderHeight />
        <h1 className="text-xl font-medium">Developer resources</h1>
      </div>

      <div className="flex max-w-5xl flex-col gap-10 pt-4 pb-24">
        {/* A row of cards once there's an SDK for more than one language. */}
        <Section title="SDKs">
          <div className="grid gap-4">
            <InstallCard
              name="TypeScript"
              badge="TS"
              description="For TypeScript and JavaScript, on Node.js, Deno, Bun, and Cloudflare Workers."
              docHref={`${DOCS_PATH}/sdks/typescript`}
              installs={[{ id: "npm", label: "npm", commands: ["npm install @usevaris/sdk"] }]}
            />
          </div>
        </Section>

        <Section title="CLI">
          <InstallCard
            name="Varis CLI"
            description="One program for every language. You don't need Node."
            docHref={`${DOCS_PATH}/cli/install`}
            installs={CLI_INSTALLS}
          />
        </Section>

        <Section title="Resources">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <LinkCard
              title="Guides"
              description="Step by step, from publishing your first service to connecting an agent."
              href={DOCS_PATH}
            />
            <LinkCard
              title="API reference"
              description="Every endpoint, and the credential each one expects."
              href={`${DOCS_PATH}/reference`}
            />
          </div>
        </Section>

        <Section title="Community">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <LinkCard
              title="GitHub"
              description="Ask questions, share what you've built, and get answers from the team."
              href={COMMUNITY_URL}
            />
          </div>
        </Section>
      </div>
    </div>
  );
}
