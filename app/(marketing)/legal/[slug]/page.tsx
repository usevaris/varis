import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { legalDocumentSlugs, readLegalDocument } from "@/lib/legal/documents";
import { LegalDocument } from "../_components/legal-document";

// One page per Markdown file in ../_content, built at build time. Any other
// slug is a 404. See lib/legal/documents.ts for the file format.
export const dynamicParams = false;

export async function generateStaticParams() {
  return (await legalDocumentSlugs()).map((slug) => ({ slug }));
}

export async function generateMetadata(
  { params }: PageProps<"/legal/[slug]">,
): Promise<Metadata> {
  const doc = await readLegalDocument((await params).slug);
  return doc ? { title: doc.title, description: doc.description } : {};
}

export default async function LegalPage({ params }: PageProps<"/legal/[slug]">) {
  const doc = await readLegalDocument((await params).slug);
  if (!doc) notFound();
  return <LegalDocument title={doc.title} updated={doc.updated} html={doc.html} />;
}
