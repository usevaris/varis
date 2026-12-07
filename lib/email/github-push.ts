// The emails about a push from the GitHub publishing app, sent to the member
// who connected the GitHub account (Q7) when a push needs them:
//
//   rejected  the person who pushed isn't a member of the workspace. The
//             creator has to act.
//   report    a member's push, where some skills didn't publish or were
//             listed with no category.
//   failed    Varis tried and couldn't finish: a problem on Varis's side.
//             Nothing for the creator to fix; they can retry.
//
// The check run on the commit says the same, in the same words: both come
// from pushRejectionWords and pushFailureWords, so they can't drift apart.
// The words fit skills and services alike.
//
// The frame (lockup, corner marks, footer) is lib/email/layout.ts.

import type { Email } from "@/lib/email/resend";
import {
  EMAIL_COLOURS as C,
  EMAIL_SANS as SANS,
  emailDocument,
  emailSection as section,
  escapeHtml,
} from "@/lib/email/layout";

export const GITHUB_PUSH_FROM = "Varis <alerts@m.usevaris.com>";

/** The push an email is about. */
export type PushDetails = {
  /** The sender's GitHub login. */
  senderLogin: string;
  /** owner/name. */
  repositoryFullName: string;
  headSha: string;
  /** The workspace's name. */
  ownerName: string;
};

/** What a check run and an email say about a push. */
export type PushWords = {
  /** One line: the check run's title and the email's headline. */
  title: string;
  paragraphs: string[];
};

export type PushRejection = PushDetails & { reason: "unknown_sender" | "not_member" };

/** Why a push wasn't published because of who pushed it. */
export function pushRejectionWords(r: PushRejection): PushWords {
  const who = `@${r.senderLogin}`;
  const why = r.reason === "unknown_sender"
    ? `No Varis account has the GitHub account ${who} linked, so Varis can't tell who published it.`
    : `The Varis account linked to ${who} isn't a member of ${r.ownerName}, and only members publish to it.`;
  return {
    title: "Not published: the pusher isn't a workspace member",
    paragraphs: [
      `${who} pushed commit ${shortSha(r.headSha)} to ${r.repositoryFullName}, and Varis didn't publish it. ${why}`,
      `To publish, push again as a member of ${r.ownerName} who has linked their GitHub account in Varis. Agents keep what they already have.`,
    ],
  };
}

export type PushFailure = PushDetails & {
  /** Whether the commit has a Varis check to re-run on GitHub. */
  canRerun: boolean;
};

/** That Varis couldn't process a push, and how to try again. */
export function pushFailureWords(f: PushFailure): PushWords {
  const retry = f.canRerun
    ? "To try again, open the commit on GitHub and re-run the Varis check, or push a new commit."
    : "To try again, push a new commit.";
  return {
    title: "Not published: Varis couldn't process this commit",
    paragraphs: [
      `Sorry: Varis received commit ${shortSha(f.headSha)} to ${f.repositoryFullName}, but a problem on our side stopped us from publishing it. We tried several times before stopping. Nothing in your repository caused this.`,
      `${retry} Agents keep what they already have in the meantime.`,
      "We've been alerted, and we're looking into it.",
    ],
  };
}

/**
 * What a member's push published, when some of it needs the creator: a
 * skill that didn't publish, or one listed with no category.
 * `paragraphs` are the pipeline's, one per skill (lib/skills/publishing/report.ts).
 */
export function pushReportWords(
  p: PushDetails & { title: string },
  paragraphs: string[],
): PushWords {
  return {
    title: p.title,
    paragraphs: [
      `Varis checked commit ${shortSha(p.headSha)} to ${p.repositoryFullName}. These skills need your attention:`,
      ...paragraphs,
      "The Varis check on the commit has the details. Agents keep what they already have.",
    ],
  };
}

/**
 * The email for a rejected or failed push. `idempotencyKey` keeps a retried
 * run from mailing twice; the caller makes it unique per check run, so a
 * re-run that ends the same way can mail again.
 */
export function githubPushEmail(args: {
  words: PushWords;
  badge: string;
  to: string;
  repositoryFullName: string;
  ownerName: string;
  idempotencyKey: string;
}): Email {
  const { words } = args;
  const subject = `Not published: a push to ${args.repositoryFullName}`;
  const footer =
    `You're receiving this because you connected GitHub to ${args.ownerName} on Varis.`;

  const body = words.paragraphs
    .map((p) =>
      `<p style="margin:0 0 16px;font-family:${SANS};font-size:15px;line-height:24px;color:${C.fg};">${escapeHtml(p)}</p>`
    )
    .join("");

  return {
    from: GITHUB_PUSH_FROM,
    to: args.to,
    subject,
    html: emailDocument({
      subject,
      preheader: words.title,
      badge: args.badge,
      sections: [
        section(
          `<p style="margin:0 0 20px;font-family:${SANS};font-size:22px;line-height:30px;color:${C.fg};">${escapeHtml(words.title)}</p>${body}`,
        ),
      ],
      tagline: "Sell to agents.",
      footer,
    }),
    text: [words.title, "", ...words.paragraphs.flatMap((p) => [p, ""]), footer].join("\n"),
    idempotencyKey: args.idempotencyKey,
  };
}

function shortSha(sha: string): string {
  return sha.slice(0, 7);
}
