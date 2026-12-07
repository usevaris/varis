import type { Metadata } from "next";
import { VARIS_APP_URL } from "@/lib/constants";
import {
  type Contributor,
  formatReleaseDate,
  githubAvatarUrl,
  githubProfileUrl,
  type Release,
  releaseIndex,
  RELEASES,
  releaseNotePath,
} from "@/lib/changelog/releases";
import { Section, SectionText } from "../_components/section";

const DESCRIPTION = "What changed in Varis, release by release.";

export const metadata: Metadata = {
  metadataBase: new URL(VARIS_APP_URL),
  title: { absolute: "Changelog | Varis" },
  description: DESCRIPTION,
  openGraph: {
    title: "Varis changelog",
    description: DESCRIPTION,
    url: "/changelog",
  },
};

/**
 * Every release, newest first, from lib/changelog/releases.ts. Each release
 * is a section of its own, numbered up from the oldest, so the newest
 * carries the highest number and a new release never renumbers the rest.
 */
export default function Changelog() {
  return (
    <main>
      <Section first>
        <SectionText level={1} heading="Changelog">
          <p>{DESCRIPTION}</p>
        </SectionText>
      </Section>
      {RELEASES.map((release, position) => (
        <ReleaseSection
          key={release.date}
          release={release}
          index={releaseIndex(position, RELEASES.length)}
        />
      ))}
    </main>
  );
}

/**
 * One release: the date and the contributors on the left, the summary on
 * the right, and the link to the release note in the section's right
 * margin. On a phone they stack: the contributors, the summary, then the
 * link.
 */
function ReleaseSection({ release, index }: { release: Release; index: string }) {
  return (
    <Section index={index} id={release.date} tight sources={<ReleaseNoteLink release={release} />}>
      <div className="grid gap-6 md:grid-cols-[minmax(0,12rem)_minmax(0,1fr)] md:gap-8">
        <div>
          <h2 className="site-title tabular-nums">
            <time dateTime={release.date}>{formatReleaseDate(release.date)}</time>
          </h2>
          <ul aria-label="Contributors" className="mt-8 space-y-5">
            {release.contributors.map((contributor) => (
              <li key={contributor.github}>
                <ContributorCard contributor={contributor} />
              </li>
            ))}
          </ul>
        </div>
        {/* site-body, at 14px with paragraphs closer together: its own size
            and spacing would outrank these utilities. */}
        <div className="space-y-2 text-[14px] leading-[1.62] text-pretty text-fg/82">
          {release.summary.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
        </div>
      </div>
    </Section>
  );
}

/**
 * The docs are another app, so a plain link, in a new tab like every docs
 * link on the website. It takes the margin's size from site-sources.
 */
function ReleaseNoteLink({ release }: { release: Release }) {
  return (
    <a
      href={releaseNotePath(release)}
      target="_blank"
      rel="noopener noreferrer"
      className="text-link underline decoration-current/35 underline-offset-2 hover:decoration-current"
    >
      Read the release note
    </a>
  );
}

/** A contributor's avatar, name, and role, linked to their GitHub profile. */
function ContributorCard({ contributor }: { contributor: Contributor }) {
  return (
    <a
      href={githubProfileUrl(contributor)}
      target="_blank"
      rel="noopener noreferrer"
      className="group flex items-center gap-3"
    >
      {/* A plain img: next/image would need github.com allowlisted, and
          the avatar is already sized by GitHub. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={githubAvatarUrl(contributor)}
        alt=""
        width={28}
        height={28}
        loading="lazy"
        className="h-7 w-7 shrink-0 bg-fg/5 object-cover"
      />
      <span className="min-w-0 text-[14px] leading-snug">
        <span className="block group-hover:text-link">{contributor.name}</span>
        <span className="block text-[13px] text-muted">{contributor.title}</span>
      </span>
    </a>
  );
}
