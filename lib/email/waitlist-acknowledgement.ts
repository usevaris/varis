// The email a new waitlist sign-up receives.
//
// Built to look like the marketing page: one ruled column, hairlines between
// sections, a grid band, monospaced kickers, the same headline, and the same
// "what you sell" cells. Email clients drop CSS gradients, SVG, and most
// layout CSS, so everything here is tables and inline styles, and the grid is
// drawn with bordered cells rather than a background.

export const WAITLIST_FROM = "Guxtin from Varis <gxtn@m.usevaris.com>";

/** The brand's light colours (.brand/03-tokens), as app/globals.css names them. */
const C = {
  bg: "#ffffff", // surface
  fg: "#15140f", // graphite
  muted: "#6a6862", // stone, text-muted
  faint: "#86837c", // graphite-400
  quiet: "#a8a59e", // graphite-300
  line: "#e4e3df", // fog, border
  lineSoft: "#f2f2f0", // off-white
  mark: "#cbc9c3", // border-strong
  accent: "#ff5b14", // signal orange, for graphics only
  link: "#b23807", // orange-700, eyebrows and links on light
  codeBg: "#f2f2f0",
};

// The horizontal lockup, as an image: email clients drop SVG, and the
// wordmark is never retyped. 28px tall keeps it over the brand's 96px
// minimum width. Served from public/brand.
const LOCKUP_URL = "https://usevaris.com/brand/varis-lockup-colour.png";
const MARK_URL = "https://usevaris.com/brand/email-mark.png";

const SANS =
  "'Geologica', -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";
const MONO =
  "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, 'Courier New', monospace";

/** Mirrors SELLABLE on the marketing page. */
const SELLABLE = [
  ["The API you already run", "If it answers over the internet, it can earn."],
  ["Your data", "Sell a query instead of negotiating a contract."],
  ["Your tools", "The functions agents already reach for, with a price attached."],
  ["The work in between", "Jobs too small to invoice are worth selling by the call."],
] as const;

const CLI_PREVIEW = [
  "$ varis publish",
  "",
  "  ✓ listed    weather-with-rainfall",
  "  ✓ priced    $0.03 per call",
  "  ✓ live      agents can find it now",
];

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** The eyebrow that names a section: uppercase, orange 700. */
function kicker(text: string, index?: string): string {
  return `<p style="margin:0;font-family:${SANS};font-size:12px;line-height:14px;font-weight:500;letter-spacing:0.06em;text-transform:uppercase;color:${C.link};">${
    index ? `<span style="color:${C.quiet};">${index}</span>&nbsp;&nbsp;` : ""
  }${text}</p>`;
}

/** A row of ruled 64px cells, standing in for the page's grid field. */
function gridBand(rows: number): string {
  const cells = 9; // 9 x 64px = 576px, inside the 600px frame's padding.
  let html = "";
  for (let r = 0; r < rows; r++) {
    html += "<tr>";
    for (let c = 0; c < cells; c++) {
      // Fades towards the bottom right, like the hero's mask.
      const border = r + c < 5 ? C.line : C.lineSoft;
      html += `<td width="64" height="32" style="width:64px;height:32px;border-right:1px solid ${border};border-bottom:1px solid ${border};font-size:0;line-height:0;">&nbsp;</td>`;
    }
    html += "</tr>";
  }
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;border-left:1px solid ${C.line};border-top:1px solid ${C.line};">${html}</table>`;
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

export function waitlistAcknowledgement(email: string): {
  subject: string;
  html: string;
  text: string;
} {
  const safeEmail = escapeHtml(email);
  const year = new Date().getFullYear();

  const cells = SELLABLE.map(
    ([title, line]) =>
      `<td width="50%" valign="top" style="width:50%;padding:24px;border-top:1px solid ${C.line};border-left:1px solid ${C.line};">
        <p style="margin:0;font-family:${SANS};font-size:15px;line-height:20px;font-weight:500;letter-spacing:-0.01em;color:${C.fg};">${title}</p>
        <p style="margin:10px 0 0;font-family:${SANS};font-size:13.5px;line-height:21px;color:${C.muted};">${line}</p>
      </td>`,
  );

  const code = CLI_PREVIEW.map((line) => escapeHtml(line) || "&nbsp;").join("<br>");

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>You're on the Varis waitlist</title>
<link href="https://fonts.googleapis.com/css2?family=Geologica:wght@400;500&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">
</head>
<body style="margin:0;padding:0;background:${C.bg};-webkit-text-size-adjust:100%;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">You're on the list. We'll write again when the doors open.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.bg};">
<tr><td align="center" style="padding:24px 12px;">

<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;border-collapse:collapse;border-left:1px solid ${C.line};border-right:1px solid ${C.line};border-top:1px solid ${C.line};">

  ${section(
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
      <td align="left"><img src="${LOCKUP_URL}" width="102" height="28" alt="Varis" style="display:block;border:0;"></td>
      <td align="right"><span style="display:inline-block;border:1px solid ${C.line};padding:7px 12px;font-family:${SANS};font-size:10px;line-height:12px;letter-spacing:0.06em;text-transform:uppercase;color:${C.faint};">Waitlist</span></td>
    </tr></table>`,
    "16px 24px",
  )}

  ${markRow()}

  ${section(
    `<span style="display:inline-block;border:1px solid ${C.line};padding:6px 12px;font-family:${SANS};font-size:11px;line-height:14px;letter-spacing:0.06em;text-transform:uppercase;color:${C.faint};"><span style="color:${C.accent};">&#9679;</span>&nbsp;&nbsp;You&rsquo;re on the list</span>
     <h1 style="margin:28px 0 0;font-family:${SANS};font-size:40px;line-height:40px;font-weight:500;letter-spacing:-0.035em;color:${C.fg};">Your next customer isn&rsquo;t a person.</h1>
     <p style="margin:24px 0 0;max-width:440px;font-family:${SANS};font-size:15px;line-height:24px;color:${C.muted};">Thanks for joining the Varis waitlist. Varis is a marketplace where autonomous agents find the services they need to get work done. When the doors open, you&rsquo;ll list something you already run, set a price, and get paid by the call.</p>
     <p style="margin:16px 0 0;max-width:440px;font-family:${SANS};font-size:15px;line-height:24px;color:${C.muted};">We&rsquo;ll write once more, on launch day. Nothing in between.</p>`,
    "36px 36px 40px",
  )}

  <tr><td style="padding:0 0 0 12px;border-bottom:1px solid ${C.line};">${gridBand(3)}</td></tr>

  ${section(
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid ${C.line};background:${C.codeBg};">
      <tr><td style="padding:10px 16px;border-bottom:1px solid ${C.line};">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
          <td style="font-family:${SANS};font-size:11px;line-height:14px;letter-spacing:0.06em;text-transform:uppercase;color:${C.faint};">varis cli</td>
          <td align="right" style="font-family:${SANS};font-size:11px;line-height:14px;letter-spacing:0.06em;text-transform:uppercase;color:${C.quiet};">In progress</td>
        </tr></table>
      </td></tr>
      <tr><td style="padding:18px 16px;font-family:${MONO};font-size:13px;line-height:21px;color:${C.fg};white-space:pre;">${code}</td></tr>
    </table>`,
    "32px 36px",
  )}

  ${section(
    `${kicker("What you&rsquo;ll sell", "01")}
     <h2 style="margin:18px 0 0;font-family:${SANS};font-size:26px;line-height:29px;font-weight:500;letter-spacing:-0.03em;color:${C.fg};">If an agent would pay for it, list it.</h2>`,
    "36px 36px 28px",
  )}

  <tr><td style="padding:0;border-bottom:1px solid ${C.line};">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin-left:-1px;">
      <tr>${cells[0]}${cells[1]}</tr>
      <tr>${cells[2]}${cells[3]}</tr>
    </table>
  </td></tr>

  ${section(
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
      <td align="left" style="font-family:${SANS};font-size:11px;line-height:16px;letter-spacing:0.06em;text-transform:uppercase;color:${C.faint};"><img src="${MARK_URL}" width="16" height="16" alt="Varis" style="display:inline-block;border:0;vertical-align:-3px;">&nbsp;&nbsp;Sell to agents, everywhere</td>
      <td align="right" style="font-family:${SANS};font-size:11px;line-height:16px;letter-spacing:0.06em;text-transform:uppercase;color:${C.faint};">&copy; ${year} Varis</td>
    </tr></table>
    <p style="margin:20px 0 0;font-family:${SANS};font-size:12px;line-height:18px;color:${C.faint};">You&rsquo;re receiving this because ${safeEmail} joined the waitlist at <a href="https://usevaris.com" style="color:${C.faint};">usevaris.com</a>. If that wasn&rsquo;t you, ignore this email and you won&rsquo;t hear from us again.</p>`,
    "24px 36px",
  )}

</table>

</td></tr>
</table>
</body>
</html>`;

  const text = [
    "YOU'RE ON THE LIST",
    "",
    "Your next customer isn't a person.",
    "",
    "Thanks for joining the Varis waitlist. Varis is a marketplace where autonomous agents find the services they need to get work done. When the doors open, you'll list something you already run, set a price, and get paid by the call.",
    "",
    "We'll write once more, on launch day. Nothing in between.",
    "",
    ...CLI_PREVIEW,
    "",
    "01  WHAT YOU'LL SELL",
    "If an agent would pay for it, list it.",
    "",
    ...SELLABLE.map(([title, line]) => `- ${title}: ${line}`),
    "",
    "--",
    "Varis. Sell to agents, everywhere.",
    `You're receiving this because ${email} joined the waitlist at usevaris.com. If that wasn't you, ignore this email and you won't hear from us again.`,
  ].join("\n");

  return { subject: "You're on the Varis waitlist", html, text };
}
