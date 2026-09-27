"use client";

import { type SubmitEvent, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CircleCheck, CircleX, Clock, Terminal, TriangleAlert } from "lucide-react";
import { Button } from "@/app/_shared/components/button";
import { TextField } from "@/app/_shared/components/inputs";
import { formatUserCode } from "@/lib/auth/user-code";
import type { DeviceRequest } from "@/lib/auth/device-request";
import { decideDeviceAction, type DecideResult } from "../actions";

function minutesAgo(iso: string): string {
  const minutes = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return "just now";
  return minutes === 1 ? "1 minute ago" : `${minutes} minutes ago`;
}

/**
 * One decision: let this machine act as you from the CLI, or not.
 *
 * `initial` is what the server found for the code in the URL, or null when
 * there was no code. Approve and deny go through a server action that records
 * the signed-in user, and the answer replaces the card.
 */
export function DeviceApproval(
  { typedCode, initial }: {
    typedCode: string;
    initial: DeviceRequest | null;
  },
) {
  const router = useRouter();
  const [result, setResult] = useState<DecideResult | null>(initial);
  const [code, setCode] = useState(typedCode);
  const [isPending, startTransition] = useTransition();

  function lookUp(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    router.push(`/authorisation/device?code=${encodeURIComponent(code.trim())}`);
  }

  function decide(userCode: string, decision: "approved" | "denied") {
    startTransition(async () => {
      setResult(await decideDeviceAction(userCode, decision));
    });
  }

  if (result?.state === "pending") {
    return (
      <div className="w-full self-center max-w-sm">
        <h1 className="text-xl font-medium text-center tracking-tight text-fg">
          Sign in to the Varis CLI?
        </h1>
        <p className="mt-3 text-sm text-center text-fg/60">
          This lets the machine below publish services as you.
        </p>

        <div className="mt-8 flex flex-col gap-4 rounded-3xl border border-fg/8 p-5">
          <div className="flex items-center gap-3">
            <Terminal className="h-5 w-5 shrink-0 text-fg/60" />
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-fg">
                {result.deviceName}
              </p>
              <p className="text-xs text-fg/60">
                Requested {minutesAgo(result.createdAt)}
              </p>
            </div>
          </div>
          <div className="flex items-center justify-between rounded-2xl bg-fg/5 px-4 py-3">
            <span className="text-xs text-fg/60">Code</span>
            <span className="font-mono text-sm tracking-widest text-fg">
              {formatUserCode(result.userCode)}
            </span>
          </div>
        </div>

        <p className="mt-4 flex gap-2 px-2 text-xs text-amber-600">
          <TriangleAlert className="h-4 w-4 shrink-0" />
          Approve only if you just ran varis login and your terminal shows this
          code. Never approve a code someone sent you.
        </p>

        <div className="mt-8 flex gap-3">
          <Button
            variant="secondary"
            className="flex-1"
            disabled={isPending}
            onClick={() => decide(result.userCode, "denied")}
          >
            Deny
          </Button>
          <Button
            className="flex-1"
            disabled={isPending}
            onClick={() => decide(result.userCode, "approved")}
          >
            {isPending ? "Saving…" : "Approve"}
          </Button>
        </div>
      </div>
    );
  }

  if (result?.state === "approved") {
    return (
      <Outcome
        icon={<CircleCheck className="h-8 w-8 text-emerald-600" />}
        title="CLI sign-in approved"
        body="Return to your terminal. It finishes signing in within a few seconds."
      />
    );
  }

  if (result?.state === "denied") {
    return (
      <Outcome
        icon={<CircleX className="h-8 w-8 text-red-600" />}
        title="CLI sign-in denied"
        body="The machine that asked is not signed in. If that was you, run varis login again."
      />
    );
  }

  if (result?.state === "expired") {
    return (
      <Outcome
        icon={<Clock className="h-8 w-8 text-fg/60" />}
        title="This code has expired"
        body="Codes last 10 minutes. Run varis login again for a new one."
      />
    );
  }

  if (result?.state === "signed_out") {
    return (
      <Outcome
        icon={<TriangleAlert className="h-8 w-8 text-amber-600" />}
        title="Your session ended"
        body="Sign in again, then reopen the link from your terminal."
      />
    );
  }

  // No code yet, a code that matched nothing, or a failed save: ask for it.
  const error = result?.state === "not_found"
    ? "No sign-in matches that code. Check the code in your terminal."
    : result?.state === "error"
    ? "Something went wrong. Try again."
    : undefined;

  return (
    <div className="w-full max-w-xs">
      <h1 className="text-2xl font-medium text-center tracking-tight text-fg">
        Sign in to the Varis CLI
      </h1>
      <p className="mt-3 text-sm text-center text-fg/60">
        Enter the code shown in your terminal after running varis login.
      </p>
      <form onSubmit={lookUp} className="mt-8 flex flex-col gap-4">
        <TextField
          label="Code"
          placeholder="WDJB-MJHT"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          error={error}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          className="font-mono tracking-widest"
        />
        <Button className="mt-4" type="submit" disabled={!code.trim()}>
          Continue
        </Button>
      </form>
    </div>
  );
}

function Outcome(
  { icon, title, body }: { icon: React.ReactNode; title: string; body: string },
) {
  return (
    <div className="flex w-full h-full max-w-sm flex-col items-center justify-center text-center">
      {icon}
      <h1 className="mt-4 text-lg font-medium tracking-tight text-fg">
        {title}
      </h1>
      <p className="mt-3 text-sm text-fg/60">{body}</p>
    </div>
  );
}
