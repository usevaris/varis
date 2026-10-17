# Legal documents

Each Markdown file here is a page on the website: `terms.md` is served at
`/legal/terms`, and a new `refunds.md` would be served at `/legal/refunds`
with no other change. File names are lowercase letters, numbers, and
hyphens; anything else, this README included, isn't published.

Start each file with front matter:

```md
---
title: Terms of service
description: The terms for using Varis.
updated: October 17, 2026
---
```

- `title` is required and is the page's heading, so the body starts at `##`.
- `description` is the page's meta description, for search results.
- `updated` shows as "Last updated …" under the title. Leave it out until the
  text is final.

The body is GitHub-flavoured Markdown: headings, lists, bold, links, tables,
quotes. Don't leave notes in HTML comments: they ship in the page source.

Before launch:

- The terms must state that refunds return credits, not money (`.docs/project.md`,
  "The credit model").
- The privacy policy is linked from the website's cookie notice, which says
  Varis only uses essential cookies. Keep the two consistent.

The loader is `lib/legal/documents.ts`; the page is `../[slug]/page.tsx`.
