// The email a creator receives the first time they fill in the intake form.
// Sent once per address by POST /api/skill-intakes.
//
// Built to look like the website: one ruled column with hairlines between
// sections. Email clients drop SVG and most layout CSS, so everything here
// is tables and inline styles.

export const SKILL_INTAKE_FROM = "Guxtin from Varis <gxtn@m.usevaris.com>";

/** The brand's light colours (.brand/03-tokens), as app/globals.css names them. */
const C = {
  bg: "#ffffff", // surface
  fg: "#15140f", // graphite
  muted: "#6a6862", // stone, text-muted
  faint: "#86837c", // graphite-400
  line: "#e4e3df", // fog, border
  mark: "#cbc9c3", // border-strong
  link: "#b23807", // orange-700, eyebrows and links on light
};

// The horizontal lockup, as an image: email clients drop SVG, and the
// wordmark is never retyped. 28px tall keeps it over the brand's 96px
// minimum width. Served from public/brand.
const LOCKUP_URL = "https://usevaris.com/brand/varis-lockup-colour.png";
const MARK_URL = "https://usevaris.com/brand/email-mark.png";

const SANS =
  "'Geologica', -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** A frame row: content inside the ruled column, with a hairline under it. */
function section(content: string, padding = "40px 36px"): string {
  return `<tr><td style="padding:${padding};border-bottom:1px solid ${C.line};">${content}</td></tr>`;
}

/** Surveyor's marks on the frame's corners, as the page draws them. */
function markRow(): string {
  return `<tr><td style="padding:0 0 0 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
    <td align="left" style="font-family:${SANS};font-size:12px;line-height:12px;color:${C.mark};padding:6px 8px 0;">+</td>
    <td align="right" style="font-family:${SANS};font-size:12px;line-height:12px;color:${C.mark};padding:6px 8px 0;">+</td>
  </tr></table></td></tr>`;
}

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
  const year = new Date().getFullYear();
  const paragraphs = copy.paragraphs.map((paragraph) => paragraph(intake.name));
  const safe = {
    email: escapeHtml(intake.email),
    githubUrl: escapeHtml(intake.githubUrl),
  };

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${escapeHtml(copy.subject)}</title>
<link href="https://fonts.googleapis.com/css2?family=Geologica:wght@300;400&display=swap" rel="stylesheet">
</head>
<body style="margin:0;padding:0;background:${C.bg};-webkit-text-size-adjust:100%;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(copy.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.bg};">
<tr><td align="center" style="padding:24px 12px;">

<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;border-collapse:collapse;border-left:1px solid ${C.line};border-right:1px solid ${C.line};border-top:1px solid ${C.line};">

  ${section(
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
      <td align="left"><img src="${LOCKUP_URL}" width="102" height="28" alt="Varis" style="display:block;border:0;"></td>
      <td align="right"><span style="display:inline-block;border:1px solid ${C.line};padding:7px 12px;font-family:${SANS};font-size:10px;line-height:12px;letter-spacing:0.06em;text-transform:uppercase;color:${C.faint};">${escapeHtml(copy.badge)}</span></td>
    </tr></table>`,
    "16px 24px",
  )}

  ${markRow()}

  ${section(
    `<h1 style="margin:0;font-family:${SANS};font-size:34px;line-height:38px;font-weight:400;letter-spacing:-0.025em;color:${C.fg};">${escapeHtml(copy.headline)}</h1>
     ${paragraphs
       .map(
         (paragraph, i) =>
           `<p style="margin:${i === 0 ? 24 : 16}px 0 0;max-width:460px;font-family:${SANS};font-size:15px;line-height:24px;font-weight:300;color:${C.muted};">${escapeHtml(paragraph)}</p>`,
       )
       .join("\n     ")}
     <p style="margin:24px 0 0;font-family:${SANS};font-size:15px;line-height:24px;font-weight:400;color:${C.fg};">${escapeHtml(copy.signature)}</p>`,
    "36px 36px 40px",
  )}

  ${section(
    `<p style="margin:0;font-family:${SANS};font-size:11px;line-height:14px;letter-spacing:0.06em;text-transform:uppercase;color:${C.faint};">${escapeHtml(copy.profileLabel)}</p>
     <p style="margin:10px 0 0;font-family:${SANS};font-size:15px;line-height:22px;"><a href="${safe.githubUrl}" style="color:${C.link};text-decoration:underline;">${safe.githubUrl}</a></p>`,
    "28px 36px",
  )}

  ${section(
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
      <td align="left" style="font-family:${SANS};font-size:11px;line-height:16px;letter-spacing:0.06em;text-transform:uppercase;color:${C.faint};"><img src="${MARK_URL}" width="16" height="16" alt="Varis" style="display:inline-block;border:0;vertical-align:-3px;">&nbsp;&nbsp;${escapeHtml(copy.tagline)}</td>
      <td align="right" style="font-family:${SANS};font-size:11px;line-height:16px;letter-spacing:0.06em;text-transform:uppercase;color:${C.faint};">&copy; ${year} Varis</td>
    </tr></table>
    <p style="margin:20px 0 0;font-family:${SANS};font-size:12px;line-height:18px;color:${C.faint};">${escapeHtml(copy.footer(intake.email))}</p>`,
    "24px 36px",
  )}

</table>

</td></tr>
</table>
</body>
</html>`;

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
