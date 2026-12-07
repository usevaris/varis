# Varis brand package

Start with `Varis-Brand-Guidelines.pdf`. It explains every file here.

| Folder | Contents |
|---|---|
| `01-logo` | Mark (two chevrons; one file for every size), wordmark, horizontal and stacked lockups. SVG and PNG. |
| `02-app-icons` | `favicon.svg`, `favicon.ico`, Apple touch icon, 192, 512, and maskable icons, `site.webmanifest`. |
| `03-tokens` | `tokens.css` (light and dark), `tailwind-theme.css` for Tailwind v4, `tokens.json`. |
| `04-fonts` | Static Geologica and JetBrains Mono instances with their Open Font Licenses. |
| `05-graphics` | Crops of the mark (the supergraphic) and construction grids. |
| `06-iconography` | Sixteen SVG icons using `currentColor`. |
| `08-motion` | Logo reveal (MP4, GIF, HTML), loader (SVG, GIF, MP4), storyboard frames. |
| `09-marketing` | Social templates, Product Hunt gallery and thumbnails, Open Graph image, slides, email signature. |
| `10-cli` | Terminal colour rules. |
| `11-readme` | README banner and divider generator, in the editorial layout. |

## Web setup

```html
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/site.webmanifest">
<meta name="theme-color" content="#FF5B14">
<meta property="og:image" content="https://usevaris.com/og-image-1200x630.png">
```

Marketing SVGs have their text outlined so they render anywhere. To change a headline, retype it in your design tool in Geologica Display SemiBold (sharpness 100), sentence case.

Run a trademark design search (USPTO, WIPO) before filing or printing at scale.
