"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Check, Copy, Loader2, TriangleAlert } from "lucide-react";
import { createDeveloperKeyAction } from "../actions";
import { developerKeysListQueryKey } from "@/lib/queries/developer";
import { Button } from "@/app/_shared/components/button";
import { TextField } from "@/app/_shared/components/inputs";

type Step = "form" | "secret";

export function CreateDeveloperKeyDialog({ isEmpty }: { isEmpty: boolean }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<Step>("form");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const [name, setName] = useState("");
  const [secret, setSecret] = useState("");

  function reset() {
    setOpen(false);
    setStep("form");
    setName("");
    setSecret("");
    setError(null);
    setCopied(false);
  }

  async function submit() {
    setPending(true);
    setError(null);

    const result = await createDeveloperKeyAction({ name });

    setPending(false);

    if (!result.ok) {
      setError(result.error);
      return;
    }

    queryClient.invalidateQueries({ queryKey: developerKeysListQueryKey });
    setSecret(result.secret);
    setStep("secret");
  }

  if (!open) {
    return (
      <Button
        onClick={() => setOpen(true)}
        variant={isEmpty ? "primary" : "secondary"}
        className={isEmpty ? "" : "waitlist-arc border-none"}
      >
        New API key
      </Button>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60">
      <div className="w-full max-w-md rounded-3xl border border-fg/8 bg-bg p-6 shadow-lg">
        {step === "form" && (
          <>
            <h2 className="mb-4 text-lg font-semibold">Create developer key</h2>
            <div className="flex flex-col gap-4">
              <TextField
                label="Name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Used to identify this key internally"
              />

              <div className="w-full flex items-start gap-2 p-3 rounded-2xl border border-blue-500/40">
                <TriangleAlert className="h-4 w-4 shrink-0 mt-0.5 text-blue-500" />
                <p className="text-xs text-fg/60">
                  This key grants full programmatic access to your account,
                  including publishing services and reading transaction data.
                </p>
              </div>

              {error && <p className="mb-3 text-sm text-red-600">{error}</p>}

              <div className="flex justify-end gap-2">
                <Button onClick={reset} variant="secondary">
                  Cancel
                </Button>
                <Button
                  onClick={submit}
                  disabled={pending || name.trim() === ""}
                >
                  {pending && <Loader2 className="h-4 w-4 animate-spin" />}
                  Create
                </Button>
              </div>
            </div>
          </>
        )}

        {step === "secret" && (
          <>
            <h2 className="mb-1 text-lg font-semibold">
              Copy your Developer Key
            </h2>
            <p className="text-sm text-fg/60">
              For security reasons, you can only see this key once. Copy it and
              if you intend to reuse it, store it somewhere secure.
            </p>

            <div className="flex items-center gap-3 my-8 rounded-xl bg-fg/10 p-3">
              <code className="flex-1 break-all font-medium text-sm">
                {secret}
              </code>
              <button
                onClick={async () => {
                  await navigator.clipboard.writeText(secret);
                  setCopied(true);
                }}
                className="shrink-0 rounded p-1.5 rounded hover:bg-fg/10"
              >
                {copied
                  ? <Check className="h-4 w-4 text-green-600" />
                  : <Copy className="h-4 w-4" />}
              </button>
            </div>

            <div className="flex justify-end">
              <Button
                onClick={reset}
                disabled={!copied}
              >
                Done
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
