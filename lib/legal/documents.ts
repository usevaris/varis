import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { Marked } from "marked";

/**
 * The legal documents on the website (/legal/terms, /legal/privacy, and any
 * added later), written as Markdown files in
 * app/(marketing)/legal/_content. A file's name is its URL: terms.md is
 * served at /legal/terms.
 *
 * Each file opens with a short front matter block:
 *
 *   ---
 *   title: Terms of service
 *   description: The terms for using Varis.
 *   updated: October 17, 2026
 *   ---
 *
 * `title` is required and becomes the page's heading, so the body starts at
 * `##`. `description` is the page's meta description. `updated` is shown
 * under the title; leave it out to show nothing.
 *
 * The files are ours, committed to the repository, so their Markdown is
 * rendered as is, HTML included. Never feed this anything a user wrote.
 */

const CONTENT_DIR = path.join(process.cwd(), "app/(marketing)/legal/_content");

/** A file name that is safe to turn into a path: no dots, no slashes. */
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export type LegalDocument = {
  slug: string;
  title: string;
  description?: string;
  updated?: string;
  /** The body, rendered to HTML. */
  html: string;
};

/** The slugs of every document, from the files in the content folder. */
export async function legalDocumentSlugs(): Promise<string[]> {
  const files = await readdir(CONTENT_DIR);
  return files
    .filter((file) => file.endsWith(".md"))
    .map((file) => file.slice(0, -".md".length))
    .filter((slug) => SLUG.test(slug))
    .sort();
}

/** One document by slug, or null when there's no such file. */
export async function readLegalDocument(slug: string): Promise<LegalDocument | null> {
  if (!SLUG.test(slug)) return null;
  let source: string;
  try {
    source = await readFile(path.join(CONTENT_DIR, `${slug}.md`), "utf8");
  } catch {
    return null;
  }
  return parseLegalDocument(slug, source);
}

/**
 * A document from its file's text. Throws when the front matter has no
 * title, so a broken file fails the build instead of shipping a blank page.
 */
export function parseLegalDocument(slug: string, source: string): LegalDocument {
  const { data, body } = splitFrontMatter(source);
  if (!data.title) {
    throw new Error(`legal/_content/${slug}.md needs a title in its front matter.`);
  }
  return {
    slug,
    title: data.title,
    description: data.description,
    updated: data.updated,
    html: renderMarkdown(body),
  };
}

/**
 * The `key: value` lines between the opening and closing `---`, and the
 * text after them. A file without front matter is all body.
 */
export function splitFrontMatter(source: string): {
  data: Record<string, string>;
  body: string;
} {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(source);
  if (!match) return { data: {}, body: source };

  const data: Record<string, string> = {};
  for (const line of match[1].split(/\r?\n/)) {
    const colon = line.indexOf(":");
    if (colon === -1) continue;
    const key = line.slice(0, colon).trim();
    const value = line.slice(colon + 1).trim().replace(/^(["'])(.*)\1$/, "$2");
    if (key) data[key] = value;
  }
  return { data, body: source.slice(match[0].length) };
}

// GitHub-flavoured Markdown: tables, autolinks, and strikethrough as well
// as the basics. Its own instance, so no other caller's settings leak in.
const markdown = new Marked({ gfm: true });

export function renderMarkdown(body: string): string {
  return markdown.parse(body, { async: false });
}
