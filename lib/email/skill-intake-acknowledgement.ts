// The email a creator receives the first time they fill in the intake form.
// Sent once per address by POST /api/skill-intakes.
//
// The frame (lockup, corner marks, footer) is lib/email/layout.ts; this file
// holds only the words and the two sections between header and footer.

import {
  EMAIL_COLOURS as C,
  EMAIL_SANS as SANS,
  emailDocument,
  emailSection as section,
  escapeHtml,
} from "@/lib/email/layout";

export const SKILL_INTAKE_FROM = "Guxtin from Varis <gxtn@m.usevaris.com>";

/** The words, in one place, so the HTML and text parts can't drift apart. */
export const SKILL_INTAKE_EMAIL = {
  subject: "Varis has your skills on its list",
  preheader: "Thanks for telling us about your skills. Here is what happens next.",
  badge: "Intake received",
  headline: "Your skills. Your price.",
  /** Each paragraph is a function of the creator's details. */
  paragraphs: [
    (name: string) => `Thanks, ${name}. Agents install skills that people write, and those people get nothing. Varis is changing that: you publish a skill, set a price, and get paid every time an agent installs or updates it.`,
    () => "I read every submission myself, and I'll reply to you by email about publishing your skills.",
  ],
  signature: "Guxtin, creator of Varis",
  profileLabel: "Your GitHub",
  tagline: "Sell to agents.",
  footer: (email: string) => `You're receiving this because ${email} filled in the intake form at usevaris.com. If that wasn't you, ignore this email and you won't hear from us again.`,
} as const;

export function skillIntakeAcknowledgement(intake: {
  name: string;
  email: string;
  githubUrl: string;
}): {
  subject: string;
  html: string;
  text: string;
} {
  const copy = SKILL_INTAKE_EMAIL;
  const paragraphs = copy.paragraphs.map((paragraph) => paragraph(intake.name));
  const safe = { githubUrl: escapeHtml(intake.githubUrl) };

  const html = emailDocument({
    subject: copy.subject,
    preheader: copy.preheader,
    badge: copy.badge,
    sections: [
      section(
        `<h1 style="margin:0;font-family:${SANS};font-size:34px;line-height:38px;font-weight:400;letter-spacing:-0.025em;color:${C.fg};">${escapeHtml(copy.headline)}</h1>
     ${paragraphs
       .map(
         (paragraph, i) =>
           `<p style="margin:${i === 0 ? 24 : 16}px 0 0;max-width:460px;font-family:${SANS};font-size:15px;line-height:24px;font-weight:300;color:${C.muted};">${escapeHtml(paragraph)}</p>`,
       )
       .join("\n     ")}
     <p style="margin:24px 0 0;font-family:${SANS};font-size:15px;line-height:24px;font-weight:400;color:${C.fg};">${escapeHtml(copy.signature)}</p>`,
        "36px 36px 40px",
      ),
      section(
        `<p style="margin:0;font-family:${SANS};font-size:11px;line-height:14px;letter-spacing:0.06em;text-transform:uppercase;color:${C.faint};">${escapeHtml(copy.profileLabel)}</p>
     <p style="margin:10px 0 0;font-family:${SANS};font-size:15px;line-height:22px;"><a href="${safe.githubUrl}" style="color:${C.link};text-decoration:underline;">${safe.githubUrl}</a></p>`,
        "28px 36px",
      ),
    ],
    tagline: copy.tagline,
    footer: copy.footer(intake.email),
  });

  const text = [
    copy.badge.toUpperCase(),
    "",
    copy.headline,
    "",
    ...paragraphs.flatMap((paragraph) => [paragraph, ""]),
    copy.signature,
    "",
    `${copy.profileLabel}: ${intake.githubUrl}`,
    "",
    "--",
    `Varis. ${copy.tagline}`,
    copy.footer(intake.email),
  ].join("\n");

  return { subject: copy.subject, html, text };
}
