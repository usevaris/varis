// Varis's releases, for /changelog. One entry per release, newest first.
// Each entry summarises a release note in the docs repository
// (content/docs/release-notes/<date>.mdx); the date is the note's slug, so
// a new entry here needs its note published first.

import { DOCS_PATH } from "@/lib/constants";

export type Contributor = {
  name: string;
  /** Their role, such as "Founder, Light Emerge". */
  title: string;
  /** Their GitHub login: the avatar and the profile link come from it. */
  github: string;
};

export type Release = {
  /** The release date, as YYYY-MM-DD. Also the release note's slug. */
  date: string;
  /** What changed, in a paragraph or two. */
  summary: string[];
  /** Everyone who contributed to the release. */
  contributors: Contributor[];
};

const GUXTIN: Contributor = {
  name: "Guxtin Ojeh",
  title: "Author, Varis",
  github: "enitxugua",
};

export const RELEASES: Release[] = [
  {
    date: "2026-12-07",
    summary: [
      "Publish skills to Varis let agents install them.",
      "Creators publish from a GitHub repository or by uploading a folder. Set a price, and earn when agents install your skills.",
      "Fees are lower for agents, dropping from 5% to 2.5%. Creators keep 90% of revenue. A payout now costs a flat $3.",
    ],
    contributors: [GUXTIN],
  },
  {
    date: "2026-11-04",
    summary: [
      "Calls can now take longer than 30 seconds. A call that's still running returns `202` with its progress, and the agent checks back for the result. A retry returns the call's output, and an agent can look up a call by its ID.",

      "Providers must upgrade to SDK 1.2.0. From 4 November 2026, Varis signs the invocation ID in every request, and SDK 1.1.0 and earlier reject them. If you verify signatures without the SDK, add the invocation ID to the signed text.",
    ],
    contributors: [
      GUXTIN,
      {
        name: "Simin Yuan",
        title: "Founder, Light Emerge",
        github: "simin-yuan",
      },
      {
        name: "Rehan Venkatesan",
        title: "Infrastructure Engineer",
        github: "Rehansanjay",
      },
    ],
  },
];

/** A release date written out, such as "7 December 2026". */
export function formatReleaseDate(date: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}

/** A contributor's GitHub profile. */
export function githubProfileUrl(
  contributor: Pick<Contributor, "github">,
): string {
  return `https://github.com/${contributor.github}`;
}

/** A contributor's GitHub avatar, at about twice the size it's shown. */
export function githubAvatarUrl(
  contributor: Pick<Contributor, "github">,
): string {
  return `${githubProfileUrl(contributor)}.png?size=64`;
}

/**
 * A release's number in the page's margin, counted up from the oldest: the
 * release at `position` in a newest-first list of `count` releases. The
 * oldest is "01".
 */
export function releaseIndex(position: number, count: number): string {
  return String(count - position).padStart(2, "0");
}

/** The release's note in the docs. */
export function releaseNotePath(release: Pick<Release, "date">): string {
  return `${DOCS_PATH}/release-notes/${release.date}`;
}
