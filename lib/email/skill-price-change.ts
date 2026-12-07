// The email to a person whose agents have a skill whose price changed (spec,
// "Price changes"; N5). One email a person, listing their agents with the
// skill. Who gets one, and the charges it quotes, come from
// public.skill_price_change_recipients; the sending is
// lib/skills/publishing/price-notices.ts.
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
import { GITHUB_PUSH_FROM } from "@/lib/email/github-push";
import { creditsToUsdDecimal } from "@/lib/money";

/** How long a new price waits before updates use it (spec, "Price changes"). */
export const UPDATE_PRICE_DELAY_DAYS = 30;

export type PriceChangeNotice = {
  to: string;
  skillId: string;
  /** `owner/name`, as agents install it. */
  handle: string;
  workspaceName: string;
  agentNames: string[];
  /** What an install charged before and charges now, the buyer fee included. */
  fromChargeCredits: number;
  toChargeCredits: number;
  /** When the price changed. Updates use it from 30 days on. */
  changedAt: Date;
  /** Keeps a retried push from mailing the same person twice. */
  idempotencyKey: string;
};

/** The words, shared by the HTML and the plain-text versions. */
export function priceChangeWords(
  n: PriceChangeNotice,
): { title: string; paragraphs: string[] } {
  const from = `$${creditsToUsdDecimal(n.fromChargeCredits)}`;
  const to = n.toChargeCredits === 0
    ? "free"
    : `$${creditsToUsdDecimal(n.toChargeCredits)}`;
  const updatesFrom = formatDay(
    new Date(n.changedAt.getTime() + UPDATE_PRICE_DELAY_DAYS * 86_400_000),
  );

  return {
    title: `${n.handle} has a new price`,
    paragraphs: [
      `The creator of ${n.handle} changed its install price from ${from} to ${to}.`,
      `New installs pay the new price from today. Agents that already have the skill keep the current price for updates until ${updatesFrom}, and the new price applies after that. Most updates are free. A qualifying major update costs about 10-20% of the install price.`,
      `${
        n.agentNames.length === 1 ? "Your agent" : "Your agents"
      } with this skill in ${n.workspaceName}: ${listOf(n.agentNames)}.`,
      "There's nothing you need to do on your end. We'll keep you posted.",
    ],
  };
}

export function skillPriceChangeEmail(n: PriceChangeNotice): Email {
  const words = priceChangeWords(n);
  const subject = `New price for ${n.handle}`;
  const footer =
    `You're receiving this because you added agents to ${n.workspaceName} on Varis that have this skill.`;
  const body = words.paragraphs
    .map((p) =>
      `<p style="margin:0 0 16px;font-family:${SANS};font-size:15px;line-height:24px;color:${C.fg};">${
        escapeHtml(p)
      }</p>`
    )
    .join("");

  return {
    from: GITHUB_PUSH_FROM,
    to: n.to,
    subject,
    html: emailDocument({
      subject,
      preheader: words.paragraphs[0],
      badge: "Price change",
      sections: [
        section(
          `<p style="margin:0 0 20px;font-family:${SANS};font-size:22px;line-height:30px;color:${C.fg};">${
            escapeHtml(words.title)
          }</p>${body}`,
        ),
      ],
      tagline: "Sell to agents.",
      footer,
    }),
    text: [words.title, "", ...words.paragraphs.flatMap((p) => [p, ""]), footer]
      .join("\n"),
    idempotencyKey: n.idempotencyKey,
  };
}

/** A day as people write it in an email: 3 January 2027, in UTC. */
function formatDay(date: Date): string {
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** "a", "a and b", "a, b, and c". */
function listOf(items: string[]): string {
  if (items.length <= 2) return items.join(" and ");
  return `${items.slice(0, -1).join(", ")}, and ${items[items.length - 1]}`;
}
