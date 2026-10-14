"use client";

import { useState, useTransition } from "react";
import { Loader2, TriangleAlert } from "lucide-react";
import { Button } from "@/app/_shared/components/button";
import { approveAgentAction, denyAgentAction } from "../actions";

/**
 * Limit presets, in the dollar strings the fields hold. Most people pick one
 * and move on; Custom opens the two fields, and blank fields mean no limit.
 */
const PRESETS = [
  { id: "light", label: "Light", perCall: "0.10", daily: "2.00" },
  { id: "standard", label: "Standard", perCall: "0.50", daily: "10.00" },
  { id: "heavy", label: "Heavy", perCall: "2.00", daily: "50.00" },
] as const;

type Choice = (typeof PRESETS)[number]["id"] | "custom";

/** The preset matching a reconnect's saved limits, or Custom. */
function initialChoice(existing: { daily: string; perCall: string } | null): Choice {
  if (!existing) return "standard";
  const match = PRESETS.find((p) =>
    p.daily === existing.daily && p.perCall === existing.perCall
  );
  return match?.id ?? "custom";
}

/** "$0.50", or "$10" for "10.00": dropping .00 keeps it short. */
function dollars(value: string): string {
  return `$${value.endsWith(".00") ? value.slice(0, -3) : value}`;
}

/**
 * One decision: let this AI client spend from the workspace's balance, within
 * these limits, or not.
 *
 * The limits and the two buttons are the page. Who is asking (the client_id
 * host, the redirect host, the loopback warning) stays on screen, because a
 * self-written client name can lie, but in small print below the decision.
 * Both buttons end with the browser leaving for the client's redirect URI.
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
  const [choice, setChoice] = useState<Choice>(() => initialChoice(existing));
  const [daily, setDaily] = useState(existing?.daily ?? "");
  const [perCall, setPerCall] = useState(existing?.perCall ?? "");
  const [confirmingNoLimits, setConfirmingNoLimits] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const preset = PRESETS.find((p) => p.id === choice);
  const limits = preset
    ? { daily: preset.daily, perCall: preset.perCall }
    : { daily, perCall };
  const noLimits = limits.daily.trim() === "" && limits.perCall.trim() === "";
  const warnNoLimits = confirmingNoLimits && noLimits;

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
    decide(() => approveAgentAction(request, limits));
  }

  return (
    <div className="w-full max-w-sm px-4 py-12">
      <h1 className="text-xl font-medium text-center tracking-tight text-fg">
        Connect {clientName} to Varis
      </h1>
      <p className="mt-2 text-sm text-center text-fg/50">
        Set what it may spend from {ownerName}&apos;s balance.
      </p>

      <div role="radiogroup" aria-label="Spend limits" className="mt-10 flex flex-col gap-2">
        {PRESETS.map((p) => (
          <Option
            key={p.id}
            selected={choice === p.id}
            onSelect={() => setChoice(p.id)}
            label={p.label}
            detail={<PresetAmounts perCall={p.perCall} daily={p.daily} />}
          />
        ))}
        <Option
          selected={choice === "custom"}
          onSelect={() => setChoice("custom")}
          label="Custom"
          detail={choice === "custom"
            ? undefined
            : <span className="text-xs text-fg/50">Set your own</span>}
        />
      </div>

      {choice === "custom" && (
        <>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <DollarField label="Per call" value={perCall} onChange={setPerCall} />
            <DollarField label="Per day" value={daily} onChange={setDaily} />
          </div>
          <p className="mt-3 text-xs text-center text-fg/40">
            Leave blank for no limit.
          </p>
        </>
      )}

      {warnNoLimits && (
        <p className="mt-6 flex gap-2 text-xs text-amber-600">
          <TriangleAlert className="h-4 w-4 shrink-0" />
          With no limits, {clientName} can spend the entire balance on one
          call.
        </p>
      )}
      {error && <p className="mt-6 text-sm text-center text-red-600">{error}</p>}

      <div className="mt-10 flex flex-col gap-2">
        <Button disabled={isPending} onClick={approve}>
          {isPending && <Loader2 className="h-4 w-4 animate-spin" />}
          {warnNoLimits ? "Approve with no limits" : "Approve"}
        </Button>
        <Button
          variant="ghost"
          disabled={isPending}
          onClick={() => decide(() => denyAgentAction(request))}
        >
          Deny
        </Button>
      </div>

      <div className="mt-12 flex flex-col gap-1.5 text-center text-xs text-fg/40">
        <p>
          Identified by <span className="text-fg/60">{clientHost}</span>
          {" · "}returns to <span className="text-fg/60">{redirectHost}</span>
        </p>
        {existing && <p>Approving replaces this client&apos;s last connection.</p>}
        {loopbackOnly && (
          <p className="text-amber-600/80">
            This client runs on your computer. Approve only if you just started
            this connection.
          </p>
        )}
        <p>Change limits and categories later from the agent&apos;s page.</p>
      </div>
    </div>
  );
}

/** One preset row: a radio, with its detail on the right. */
function Option(
  { selected, onSelect, label, detail }: {
    selected: boolean;
    onSelect: () => void;
    label: string;
    detail?: React.ReactNode;
  },
) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={`flex items-center justify-between rounded-full px-5 py-3 text-left transition-colors cursor-pointer ${
        selected
          ? "spectrum-border bg-blue-500/5"
          : "border-fg/8 border hover:border-fg/20"
      }`}
    >
      <span className="text-sm font-medium text-fg">{label}</span>
      {detail}
    </button>
  );
}

/** A preset's two limits, as columns: the amount over what it limits. */
function PresetAmounts({ perCall, daily }: { perCall: string; daily: string }) {
  return (
    <span className="flex gap-4 text-right">
      <Amount value={dollars(perCall)} unit="per call" />
      <Amount value={dollars(daily)} unit="per day" />
    </span>
  );
}

function Amount({ value, unit }: { value: string; unit: string }) {
  return (
    <span className="flex w-14 flex-col">
      <span className="text-sm font-medium leading-tight tabular-nums text-fg">{value}</span>
      <span className="text-[11px] text-fg/50">{unit}</span>
    </span>
  );
}

/** A large, centred dollar amount, like the top-up picker's. */
function DollarField(
  { label, value, onChange }: {
    label: string;
    value: string;
    onChange: (value: string) => void;
  },
) {
  return (
    <label className="flex flex-col items-center gap-1 rounded-3xl border border-fg/8 px-3 py-5 focus-within:border-blue-500/50">
      <span className="flex items-baseline text-3xl font-semibold tracking-tight tabular-nums">
        <span className="text-fg/25">$</span>
        <input
          value={value}
          onChange={(e) => onChange(e.target.value.replace(/[^\d.,]/g, ""))}
          inputMode="decimal"
          autoComplete="off"
          placeholder="—"
          aria-label={`${label} limit in dollars`}
          style={{ width: `${Math.max(value.length, 3)}ch` }}
          className="bg-transparent text-center text-fg outline-none placeholder:text-fg/25"
        />
      </span>
      <span className="text-xs text-fg/50">{label}</span>
    </label>
  );
}
