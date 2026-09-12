"use client";

import { useState } from "react";
import { Check, Copy, Loader2, TriangleAlert } from "lucide-react";
import { createAgentAction } from "../actions";
import { workspaceQuery } from "@/lib/queries/identity";

type Step = "form" | "confirm" | "secret";

export function CreateAgentDialog() {
  const { data: workspace } = workspaceQuery();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<Step>("form");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const [name, setName] = useState("");
  const [daily, setDaily] = useState("");
  const [perCall, setPerCall] = useState("");
  const [secret, setSecret] = useState("");

  const unlimited = daily.trim() === "" && perCall.trim() === "";

  function reset() {
    setOpen(false);
    setStep("form");
    setName("");
    setDaily("");
    setPerCall("");
    setSecret("");
    setError(null);
    setCopied(false);
  }

  async function submit() {
    setPending(true);
    setError(null);

    if (!workspace) {
      return;
    }

    const result = await createAgentAction({
      name,
      ownerId: workspace?.id,
      dailyCreditLimit: daily.trim() === "" ? null : Number(daily),
      perCallCreditLimit: perCall.trim() === "" ? null : Number(perCall),
      categorySlugs: null,
    });

    setPending(false);

    if (!result.ok) {
      setError(result.error);
      setStep("form");
      return;
    }

    setSecret(result.secret);
    setStep("secret");
  }

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="rounded-md bg-neutral-900 px-3 py-2 text-sm text-white"
      >
        Create agent
      </button>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
      <div className="w-full max-w-md rounded-lg bg-white p-6 shadow-lg">
        {step === "form" && (
          <>
            <h2 className="mb-4 text-lg font-semibold">Create agent</h2>

            <label className="mb-1 block text-sm">Name</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Research agent"
              className="mb-4 w-full rounded border px-3 py-2 text-sm"
            />

            <label className="mb-1 block text-sm">Credits per call</label>
            <input
              value={perCall}
              onChange={(e) => setPerCall(e.target.value)}
              inputMode="numeric"
              placeholder="Leave blank for no limit"
              className="mb-4 w-full rounded border px-3 py-2 text-sm"
            />

            <label className="mb-1 block text-sm">Credits per day</label>
            <input
              value={daily}
              onChange={(e) => setDaily(e.target.value)}
              inputMode="numeric"
              placeholder="Leave blank for no limit"
              className="mb-4 w-full rounded border px-3 py-2 text-sm"
            />

            {error && <p className="mb-3 text-sm text-red-600">{error}</p>}

            <div className="flex justify-end gap-2">
              <button onClick={reset} className="px-3 py-2 text-sm">
                Cancel
              </button>
              <button
                onClick={() => (unlimited ? setStep("confirm") : submit())}
                disabled={pending || name.trim() === ""}
                className="flex items-center gap-2 rounded-md bg-neutral-900 px-3 py-2 text-sm text-white disabled:opacity-50"
              >
                {pending && <Loader2 className="h-4 w-4 animate-spin" />}
                Create
              </button>
            </div>
          </>
        )}

        {step === "confirm" && (
          <>
            <div className="mb-4 flex items-start gap-3">
              <TriangleAlert className="mt-0.5 h-5 w-5 text-amber-600" />
              <div>
                <h2 className="text-lg font-semibold">No spend limits</h2>
                <p className="mt-1 text-sm text-neutral-600">
                  This agent can spend your entire credit balance on a single
                  call. You can add limits later from this page.
                </p>
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                onClick={() => setStep("form")}
                className="px-3 py-2 text-sm"
              >
                Set limits
              </button>
              <button
                onClick={submit}
                disabled={pending}
                className="flex items-center gap-2 rounded-md bg-amber-600 px-3 py-2 text-sm text-white disabled:opacity-50"
              >
                {pending && <Loader2 className="h-4 w-4 animate-spin" />}
                Create without limits
              </button>
            </div>
          </>
        )}

        {step === "secret" && (
          <>
            <h2 className="mb-2 text-lg font-semibold">Copy your key</h2>
            <p className="mb-4 text-sm text-neutral-600">
              This is the only time you can see this key. Store it before you
              close this dialog.
            </p>

            <div className="mb-4 flex items-center gap-2 rounded border bg-neutral-50 p-3">
              <code className="flex-1 break-all font-mono text-xs">
                {secret}
              </code>
              <button
                onClick={async () => {
                  await navigator.clipboard.writeText(secret);
                  setCopied(true);
                }}
                className="shrink-0 rounded p-1 hover:bg-neutral-200"
              >
                {copied
                  ? <Check className="h-4 w-4 text-green-600" />
                  : <Copy className="h-4 w-4" />}
              </button>
            </div>

            <div className="flex justify-end">
              <button
                onClick={reset}
                disabled={!copied}
                className="rounded-md bg-neutral-900 px-3 py-2 text-sm text-white disabled:opacity-50"
              >
                Done
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
