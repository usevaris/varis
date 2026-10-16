import type { Metadata } from "next";
import { LegalDocument } from "../_components/legal-document";

export const metadata: Metadata = {
  title: "Privacy policy",
  description: "What Varis collects, and why.",
};

// Stub. Replace the children with the final text, as h2, p, and ul elements,
// and set `updated`. The website's cookie notice links here.
export default function PrivacyPage() {
  return (
    <LegalDocument title="Privacy policy">
      <p>
        We&rsquo;re finishing this policy now. It&rsquo;ll be here shortly.
      </p>
    </LegalDocument>
  );
}
