# README art

`readme_art.py` draws a repository's README banner and section divider in the
site's editorial layout: frame lines and ticks, the mark in the sidebar, a
numbered heading, sources in the right margin, and a bleed card with a still
glyph field. All text is outlined in Geologica and JetBrains Mono from
`../04-fonts`, so GitHub renders the brand fonts.

## Generate

You need Python 3 and fontTools (`pip install fonttools`).

```sh
python3 .brand/11-readme/readme_art.py <repo>/.github/assets \
  "Varis skills" \
  "Skills for AI agents, published from GitHub" \
  "and delivered over the air through Varis." \
  --source "usevaris.com" --source "github.com/usevaris/skills"
```

It writes `banner-light.svg`, `banner-dark.svg`, `rule-light.svg`, and
`rule-dark.svg`. Keep the title short (it doesn't wrap) and the body to two
lines of about 45 characters. Keep each source to about 28 characters so it
fits inside the right margin.

Copy the marks alongside them:

```sh
cp .brand/01-logo/mark/varis-mark-graphite.svg <repo>/.github/assets/mark-light.svg
sed 's/#FFFFFF/#F2F2F0/' .brand/01-logo/mark/varis-mark-white.svg > <repo>/.github/assets/mark-dark.svg
```

## Use in a README

Start the README with the banner, number the sections from 02 (the banner
is 01), put a rule between sections, and end with the centred mark and
links. The `skills` repository's README is the reference:

```html
<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/banner-dark.svg">
  <img src=".github/assets/banner-light.svg" alt="<title>: <body text>" width="100%">
</picture>
```

```html
<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/rule-dark.svg">
  <img src=".github/assets/rule-light.svg" alt="" width="100%">
</picture>
```

Headings take the form `## 02&ensp;Skills`.
