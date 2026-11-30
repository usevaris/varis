// The frame every Varis email shares, so each template writes only its own
// words: one ruled column with hairlines between sections, the lockup and a
// badge at the top, surveyor's marks on the corners, and the tagline and
// footer at the bottom. It looks like the website.
//
// Email clients drop SVG and most layout CSS, so everything here is tables
// and inline styles, and the wordmark is an image, never retyped.

/** The brand's light colours (.brand/03-tokens), as app/globals.css names them. */
export const EMAIL_COLOURS = {
  bg: "#ffffff", // surface
  fg: "#15140f", // graphite
  muted: "#6a6862", // stone, text-muted
  faint: "#86837c", // graphite-400
  line: "#e4e3df", // fog, border
  mark: "#cbc9c3", // border-strong
  link: "#b23807", // orange-700, eyebrows and links on light
} as const;

// The horizontal lockup, as an image. 28px tall keeps it over the brand's
// 96px minimum width. Served from public/brand.
const LOCKUP_URL = "https://usevaris.com/brand/varis-lockup-colour.png";
const MARK_URL = "https://usevaris.com/brand/email-mark.png";

export const EMAIL_SANS =
  "'Geologica', -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";

const C = EMAIL_COLOURS;

/** Escapes text for HTML. Everything a template didn't write itself goes through this. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** A frame row: content inside the ruled column, with a hairline under it. */
export function emailSection(content: string, padding = "40px 36px"): string {
  return `<tr><td style="padding:${padding};border-bottom:1px solid ${C.line};">${content}</td></tr>`;
}

/** Surveyor's marks on the frame's corners, as the page draws them. */
function markRow(): string {
  return `<tr><td style="padding:0 0 0 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
    <td align="left" style="font-family:${EMAIL_SANS};font-size:12px;line-height:12px;color:${C.mark};padding:6px 8px 0;">+</td>
    <td align="right" style="font-family:${EMAIL_SANS};font-size:12px;line-height:12px;color:${C.mark};padding:6px 8px 0;">+</td>
  </tr></table></td></tr>`;
}

export type EmailFrame = {
  /** The subject, also the document's title. */
  subject: string;
  /** The line clients show beside the subject in the inbox. */
  preheader: string;
  /** The small label at the top right, such as "Intake received". */
  badge: string;
  /** The template's own sections, each built with emailSection. */
  sections: string[];
  /** The tagline beside the mark in the footer. */
  tagline: string;
  /** The footer's small print: who it was sent to, and why. Plain text. */
  footer: string;
};

/** A complete HTML email: the frame around a template's sections. */
export function emailDocument(frame: EmailFrame): string {
  const year = new Date().getFullYear();

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${escapeHtml(frame.subject)}</title>
<link href="https://fonts.googleapis.com/css2?family=Geologica:wght@300;400&display=swap" rel="stylesheet">
</head>
<body style="margin:0;padding:0;background:${C.bg};-webkit-text-size-adjust:100%;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(frame.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.bg};">
<tr><td align="center" style="padding:24px 12px;">

<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;border-collapse:collapse;border-left:1px solid ${C.line};border-right:1px solid ${C.line};border-top:1px solid ${C.line};">

  ${emailSection(
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
      <td align="left"><img src="${LOCKUP_URL}" width="102" height="28" alt="Varis" style="display:block;border:0;"></td>
      <td align="right"><span style="display:inline-block;border:1px solid ${C.line};padding:7px 12px;font-family:${EMAIL_SANS};font-size:10px;line-height:12px;letter-spacing:0.06em;text-transform:uppercase;color:${C.faint};">${escapeHtml(frame.badge)}</span></td>
    </tr></table>`,
    "16px 24px",
  )}

  ${markRow()}

  ${frame.sections.join("\n\n  ")}

  ${emailSection(
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
      <td align="left" style="font-family:${EMAIL_SANS};font-size:11px;line-height:16px;letter-spacing:0.06em;text-transform:uppercase;color:${C.faint};"><img src="${MARK_URL}" width="16" height="16" alt="Varis" style="display:inline-block;border:0;vertical-align:-3px;">&nbsp;&nbsp;${escapeHtml(frame.tagline)}</td>
      <td align="right" style="font-family:${EMAIL_SANS};font-size:11px;line-height:16px;letter-spacing:0.06em;text-transform:uppercase;color:${C.faint};">&copy; ${year} Varis</td>
    </tr></table>
    <p style="margin:20px 0 0;font-family:${EMAIL_SANS};font-size:12px;line-height:18px;color:${C.faint};">${escapeHtml(frame.footer)}</p>`,
    "24px 36px",
  )}

</table>

</td></tr>
</table>
</body>
</html>`;
}
