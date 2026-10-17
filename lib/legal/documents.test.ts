import { describe, expect, it } from "vitest";
import {
  legalDocumentSlugs,
  parseLegalDocument,
  readLegalDocument,
  renderMarkdown,
  splitFrontMatter,
} from "./documents";

describe("splitFrontMatter", () => {
  it("reads key: value lines and returns the rest as the body", () => {
    const { data, body } = splitFrontMatter(
      "---\ntitle: Terms of service\nupdated: \"October 17, 2026\"\n---\n\n## One\n",
    );
    expect(data).toEqual({ title: "Terms of service", updated: "October 17, 2026" });
    expect(body).toBe("\n## One\n");
  });

  it("keeps colons in a value", () => {
    expect(splitFrontMatter("---\ndescription: Refunds: credits, not money\n---\n").data)
      .toEqual({ description: "Refunds: credits, not money" });
  });

  it("treats a file without front matter as all body", () => {
    expect(splitFrontMatter("## One\n")).toEqual({ data: {}, body: "## One\n" });
  });

  it("reads Windows line endings", () => {
    expect(splitFrontMatter("---\r\ntitle: Privacy\r\n---\r\nBody").data).toEqual({ title: "Privacy" });
  });
});

describe("parseLegalDocument", () => {
  it("renders the body to HTML", () => {
    const doc = parseLegalDocument(
      "terms",
      "---\ntitle: Terms\n---\n## Payments\n\n- **Refunds** return credits.\n",
    );
    expect(doc.title).toBe("Terms");
    expect(doc.updated).toBeUndefined();
    expect(doc.html).toContain("<h2>Payments</h2>");
    expect(doc.html).toContain("<li><strong>Refunds</strong> return credits.</li>");
  });

  it("fails without a title, so a broken file fails the build", () => {
    expect(() => parseLegalDocument("terms", "## No front matter\n")).toThrow(/needs a title/);
  });
});

describe("renderMarkdown", () => {
  it("renders tables and links", () => {
    const html = renderMarkdown(
      "| Cookie | Purpose |\n| --- | --- |\n| sb | Keeps you signed in |\n\n[Docs](https://usevaris.com/docs)",
    );
    expect(html).toContain("<table>");
    expect(html).toContain('<a href="https://usevaris.com/docs">Docs</a>');
  });
});

describe("the documents on disk", () => {
  it("has the terms and the privacy policy, each with a title", async () => {
    const slugs = await legalDocumentSlugs();
    expect(slugs).toEqual(expect.arrayContaining(["privacy", "terms"]));
    for (const slug of slugs) {
      expect((await readLegalDocument(slug))?.title).toBeTruthy();
    }
  });

  it("returns null for a missing document or a path, never reading outside the folder", async () => {
    expect(await readLegalDocument("refunds")).toBeNull();
    expect(await readLegalDocument("../../package")).toBeNull();
    expect(await readLegalDocument("terms.md")).toBeNull();
  });
});
