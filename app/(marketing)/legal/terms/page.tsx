import type { Metadata } from "next";
import { LegalDocument } from "../_components/legal-document";

export const metadata: Metadata = {
  title: "Terms of service",
  description: "The terms for using Varis.",
};

// Stub. Replace the children with the final text, as h2, p, and ul elements,
// and set `updated`. The terms must state that refunds return credits, not
// money (project.md, "The credit model").
export default function TermsPage() {
  return (
    <LegalDocument title="Terms of service">
      <p>
        We&rsquo;re finishing these terms now. They&rsquo;ll be here shortly.
      </p>
    </LegalDocument>
  );
}
