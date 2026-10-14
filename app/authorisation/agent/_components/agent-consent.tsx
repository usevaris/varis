"use client";

import { useState, useTransition } from "react";
import { Bot, Loader2, TriangleAlert } from "lucide-react";
import { Button } from "@/app/_shared/components/button";
import { TextField } from "@/app/_shared/components/inputs";
import { approveAgentAction, denyAgentAction } from "../actions";

/**
 * One decision: let this AI client spend from the workspace's balance, within
 * these limits, or not.
 *
 * The client's name is whatever it wrote about itself, so the host of its
 * client_id is shown beside it, and the host its answer goes to. Both buttons
 * end with the browser leaving for the client's redirect URI.
 */
export function AgentConsent(
  {
    request,
    clientName,
    clientHost,
    redirectHost,
    loopbackOnly,
    ownerName,
    existing,
  }: {
    request: string;
    clientName: string;
    clientHost: string;
    redirectHost: string;
    loopbackOnly: boolean;
    ownerName: string;
    existing: { daily: string; perCall: string } | null;
  },
) {
  const [daily, setDaily] = useState(existing?.daily ?? "");
  const [perCall, setPerCall] = useState(existing?.perCall ?? "");
  const [confirmingNoLimits, setConfirmingNoLimits] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const noLimits = daily.trim() === "" && perCall.trim() === "";

  function decide(action: () => ReturnType<typeof denyAgentAction>) {
    setError(null);
    startTransition(async () => {
      const result = await action();
      if (result.ok) {
        // A loopback or third-party URL: leave the app entirely.
        window.location.assign(result.redirectTo);
      } else {
        setConfirmingNoLimits(false);
        setError(result.error);
      }
    });
  }

  function approve() {
    if (noLimits && !confirmingNoLimits) {
      setConfirmingNoLimits(true);
      return;
    }
    decide(() => approveAgentAction(request, { daily, perCall }));
  }

  return (
    <div className="w-full self-center max-w-sm px-4">
      <h1 className="text-xl font-medium text-center tracking-tight text-fg">
        Connect {clientName} to Varis?
      </h1>
      <p className="mt-3 text-sm text-center text-fg/60">
        {clientName} will search and call services, paid from {ownerName}
        &apos;s balance, within the limits you set.
      </p>

      <div className="mt-8 flex flex-col gap-4 rounded-3xl border border-fg/8 p-5">
        <div className="flex items-center gap-3">
          <Bot className="h-5 w-5 shrink-0 text-fg/60" />
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-fg">{clientName}</p>
            <p className="truncate text-xs text-fg/60">Identified by {clientHost}</p>
          </div>
        </div>
        <div className="flex items-center justify-between gap-3 rounded-2xl bg-fg/5 px-4 py-3">
          <span className="text-xs text-fg/60">Returns to</span>
          <span className="truncate font-mono text-xs text-fg">{redirectHost}</span>
        </div>
        {existing && (
          <p className="text-xs text-fg/60">
            You connected this client before. Approving replaces that connection
            and saves the limits below.
          </p>
        )}
      </div>

      {loopbackOnly && (
        <p className="mt-4 flex gap-2 px-2 text-xs text-amber-600">
          <TriangleAlert className="h-4 w-4 shrink-0" />
          This client runs on your computer, and any program on it could use
          this name. Approve only if you just started this connection yourself.
        </p>
      )}

      <div className="mt-6 flex flex-col rounded-2xl border border-blue-500/40 p-3">
        <p className="text-sm font-medium">Spend limits</p>
        <p className="mt-1 text-xs text-fg/60">
          In US dollars. Leave a field blank for no limit. You can change these,
          and the categories it may use, from the agent&apos;s page later.
        </p>
        <div className="mt-4 flex gap-4">
          <TextField
            label="Per call"
            value={perCall}
            onChange={(e) => setPerCall(e.target.value)}
            inputMode="decimal"
            placeholder="0.50"
            autoComplete="off"
          />
          <TextField
            label="Per day"
            value={daily}
            onChange={(e) => setDaily(e.target.value)}
            inputMode="decimal"
            placeholder="5.00"
            autoComplete="off"
          />
        </div>
      </div>

      {confirmingNoLimits && noLimits && (
        <p className="mt-4 flex gap-2 px-2 text-xs text-amber-600">
          <TriangleAlert className="h-4 w-4 shrink-0" />
          With no limits, {clientName} can spend {ownerName}&apos;s entire
          balance on one call. Approve again to confirm, or set limits.
        </p>
      )}

      {error && <p className="mt-4 px-2 text-sm text-red-600">{error}</p>}

      <div className="mt-8 flex gap-3">
        <Button
          variant="secondary"
          className="flex-1"
          disabled={isPending}
          onClick={() => decide(() => denyAgentAction(request))}
        >
          Deny
        </Button>
        <Button className="flex-1" disabled={isPending} onClick={approve}>
          {isPending && <Loader2 className="h-4 w-4 animate-spin" />}
          {confirmingNoLimits && noLimits ? "Approve, no limits" : "Approve"}
        </Button>
      </div>
    </div>
  );
}
