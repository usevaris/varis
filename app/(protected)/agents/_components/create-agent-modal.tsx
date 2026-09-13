"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Check, Copy, Loader2, TriangleAlert } from "lucide-react";
import { createAgentAction } from "../actions";
import { workspaceQuery } from "@/lib/queries/identity";
import { agentsListQueryKey } from "@/lib/queries/agent";
import { Button } from "@/app/_shared/components/button";
import { NumberConstraint, TextField } from "@/app/_shared/components/inputs";

type Step = "form" | "confirm" | "secret";

export function CreateAgentDialog({ isEmpty }: { isEmpty: boolean }) {
  const { data: workspace } = workspaceQuery();
  const queryClient = useQueryClient();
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

    queryClient.invalidateQueries({ queryKey: agentsListQueryKey });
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
        Create agent
      </Button>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60">
      <div className="w-full max-w-md rounded-3xl border border-fg/8 bg-bg p-6 shadow-lg">
        {step === "form" && (
          <>
            <h2 className="mb-4 text-lg font-semibold">Create agent</h2>
            <div className="flex flex-col gap-4">
              <TextField
                label="Name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Research agent"
              />

              <div className="w-full flex flex-col p-3 rounded-2xl border border-blue-500/40">
                <p className="font-medium text-sm">Limits</p>
                <p className="text-xs text-fg/60 mt-1">
                  How much is this agent allowed to spend? Leave blank for carte
                  blanche.
                </p>
                <div className="w-full flex gap-4 mt-6">
                  <TextField
                    label="Per request"
                    value={perCall}
                    onChange={(e) => setPerCall(e.target.value)}
                    type="number"
                    helperText={!perCall
                      ? undefined
                      : `~${(Number(perCall) / 10000).toFixed(2)} USD`}
                    placeholder="2000"
                  />
                  <TextField
                    label="Per day"
                    value={daily}
                    onChange={(e) => setDaily(e.target.value)}
                    type="number"
                    helperText={!daily
                      ? undefined
                      : `~${(Number(daily) / 10000).toFixed(2)} USD`}
                    placeholder="2000"
                  />
                </div>
                <div className="text-xs p-2 w-full bg-blue-500/20 mt-4">
                  Enter credit equivalent.{" "}
                  <span className="font-medium">
                    100 credits = 1 cent (0.01 USD).
                  </span>
                </div>
              </div>

              {error && <p className="mb-3 text-sm text-red-600">{error}</p>}

              <div className="flex justify-end gap-2">
                <Button onClick={reset} variant="secondary">
                  Cancel
                </Button>
                <Button
                  onClick={() => (unlimited ? setStep("confirm") : submit())}
                  disabled={pending || name.trim() === ""}
                >
                  {pending && <Loader2 className="h-4 w-4 animate-spin" />}
                  Create
                </Button>
              </div>
            </div>
          </>
        )}

        {step === "confirm" && (
          <>
            <div className="mb-4 flex items-start gap-3">
              <div>
                <h2 className="text-lg font-semibold">Going Carte Blanche?</h2>
                <p className="mt-2 text-sm text-neutral-600">
                  You're creating an agent with no spending limit. It's a ballsy
                  move, are you sure you want to proceed?
                </p>
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <Button
                onClick={() => setStep("form")}
                variant="ghost"
              >
                Set limits
              </Button>
              <Button
                onClick={submit}
                disabled={pending}
              >
                <div className="flex gap-2 items-center">
                  {pending && <Loader2 className="h-4 w-4 animate-spin" />}
                  Go Carte Blanche
                </div>
              </Button>
            </div>
          </>
        )}

        {step === "secret" && (
          <>
            <h2 className="mb-1 text-lg font-semibold">Copy your Agent Key</h2>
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
