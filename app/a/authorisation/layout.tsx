import Link from "next/link";
import { getLogo } from "@/lib/brand";
import { SignedInAccount } from "./_components/signed-in-account";

// Focused pages that grant access: the CLI's device approval, and the agent
// consent screen at /authorisation/agent. No sidebar, so the one decision on
// the page is the only thing on it. next.config.ts forbids framing both.
export default function AuthorisationLayout(
  { children }: { children: React.ReactNode },
) {
  return (
    <div className="flex min-h-screen flex-col items-center gap-4 justify-center">
      <div className="sticky top-0 z-50 px-6 py-3 border-b border-fg/5 w-full bg-bg flex gap-4 items-center justify-between">
        <Link href="/a/dashboard" aria-label="Varis dashboard">
          {getLogo()}
        </Link>
        <SignedInAccount />
      </div>
      <div className="h-full">
        {children}
      </div>
    </div>
  );
}
