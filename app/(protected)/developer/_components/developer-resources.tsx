"use client";

import { useState } from "react";
import { ArrowUpRight, Check, Copy } from "lucide-react";
import { signingKeysQuery } from "@/lib/queries/developer";
import { Skeleton } from "@/app/_shared/components/skeleton";

export function DeveloperResources() {
  return (
    <div className="p-4 w-full rounded-3xl bg-fg/4 border border-fg/8">
      <h2 className="text-lg font-semibold text-fg mb-4">
        Resources
      </h2>
      <div className="flex flex-wrap gap-4">
        <SigningKeyCard />
      </div>
    </div>
  );
}

function SigningKeyCard() {
  const { data: keys, isPending, isError, error } = signingKeysQuery();
  const [copied, setCopied] = useState(false);

  const key = keys?.[0];

  async function copy() {
    if (!key) return;
    await navigator.clipboard.writeText(key.public_key_pem);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div className="w-full max-w-1/3 flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <p className="text-sm">
          Signing public key{" "}
          {key?.alg && <span>({key.alg.toUpperCase()})</span>}
        </p>
        {
          /* <a
          href="/docs/verify-requests"
          className="flex items-center gap-1 text-xs text-fg/60 hover:text-fg"
        >
          Verifying requests
          <ArrowUpRight className="h-3 w-3" />
        </a> */
        }
      </div>

      {isError
        ? (
          <p className="text-xs text-red-600">
            Could not load the signing key: {error.message ?? ""}
          </p>
        )
        : isPending || !key
        ? <Skeleton className="h-16 w-full rounded-lg" />
        : (
          <>
            <div className="flex items-start gap-3 rounded-xl bg-fg/5 p-3">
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
          </>
        )}
    </div>
  );
}
