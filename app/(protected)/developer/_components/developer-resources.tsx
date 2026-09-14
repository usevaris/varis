"use client";

import { useState } from "react";
import { ArrowUpRight, Check, Copy } from "lucide-react";
import { signingKeysQuery } from "@/lib/queries/developer";
import { Skeleton } from "@/app/_shared/components/skeleton";

export function DeveloperResources() {
  return (
    <div className="py-4">
      <h2 className="text-sm font-medium text-fg/60 mb-3">
        Developer resources
      </h2>
      <div className="flex flex-wrap gap-4">
        <SigningKeyCard />
      </div>
    </div>
  );
}

function SigningKeyCard() {
  const { data: keys, isPending, isError } = signingKeysQuery();
  const [copied, setCopied] = useState(false);

  const key = keys?.[0];

  async function copy() {
    if (!key) return;
    await navigator.clipboard.writeText(key.public_key_pem);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div className="w-full max-w-lg flex flex-col gap-3 rounded-2xl border border-fg/8 p-4">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium">Request signing public key</p>
        <a
          href="/docs/verify-requests"
          className="flex items-center gap-1 text-xs text-fg/60 hover:text-fg"
        >
          Verifying requests
          <ArrowUpRight className="h-3 w-3" />
        </a>
      </div>

      {isError
        ? <p className="text-xs text-red-600">Could not load the signing key.</p>
        : isPending || !key
        ? <Skeleton className="h-20 w-full rounded-lg" />
        : (
          <>
            <div className="flex items-start gap-3 rounded-xl bg-fg/10 p-3">
              <pre className="flex-1 min-w-0 overflow-x-auto whitespace-pre-wrap break-all font-mono text-xs">
                {key.public_key_pem}
              </pre>
              <button
                onClick={copy}
                className="shrink-0 rounded p-1.5 hover:bg-fg/10"
              >
                {copied
                  ? <Check className="h-4 w-4 text-green-600" />
                  : <Copy className="h-4 w-4" />}
              </button>
            </div>
            <p className="text-xs text-fg/60">
              Every invocation is signed with the matching{" "}
              <code className="text-fg/80">{key.alg}</code>{" "}
              private key (kid <code className="text-fg/80">{key.kid}</code>).
              Verify the <code className="text-fg/80">X-Varis-Signature</code>{" "}
              header against{" "}
              <code className="text-fg/80">
                {"{X-Varis-Timestamp}.{raw body}"}
              </code>, and reject requests where{" "}
              <code className="text-fg/80">X-Varis-Timestamp</code>{" "}
              is more than 5 minutes old.
            </p>
          </>
        )}
    </div>
  );
}
