"use client";

import { type SubmitEvent, useState, useTransition } from "react";
import { changePasswordAction } from "@/app/(protected)/settings/actions";
import { MIN_PASSWORD_LENGTH } from "@/lib/auth/password";
import { Button } from "../button";
import { TextField } from "../inputs";
import { PaneHeading } from "./pane-heading";

type Errors = { current?: string; new?: string; confirm?: string };

/** Password change. The current password is checked on the server first. */
export function SecurityPane() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [done, setDone] = useState(false);
  const [isPending, startTransition] = useTransition();

  function handleSubmit(e: SubmitEvent) {
    e.preventDefault();
    setDone(false);

    const found: Errors = {};
    if (!current) found.current = "Enter your current password.";
    if (next.length < MIN_PASSWORD_LENGTH) {
      found.new = `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
    }
    if (confirm !== next) found.confirm = "The passwords don't match.";
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    startTransition(async () => {
      const result = await changePasswordAction(current, next);
      if (result.error) {
        setErrors({ [result.field ?? "new"]: result.error });
        return;
      }
      setCurrent("");
      setNext("");
      setConfirm("");
      setDone(true);
    });
  }

  return (
    <div className="flex w-full items-center flex-col">
      <div className="w-full max-w-md">
        <PaneHeading
          title="Security"
          description="Change the password you use to sign in to the dashboard."
        />
      </div>

      <form
        onSubmit={handleSubmit}
        className="mt-10 max-w-xs w-full flex flex-col gap-3"
      >
        <TextField
          label="Current password"
          type="password"
          autoComplete="current-password"
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
          error={errors.current}
        />
        <TextField
          label="New password"
          type="password"
          autoComplete="new-password"
          value={next}
          onChange={(e) => setNext(e.target.value)}
          error={errors.new}
        />
        <TextField
          label="Confirm new password"
          type="password"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          error={errors.confirm}
        />
        <div className="mt-2 flex items-center justify-end gap-3">
          {done && <p className="text-xs text-fg/60">Password changed</p>}
          <Button type="submit" disabled={isPending} className="py-2!">
            {isPending ? "Changing…" : "Change password"}
          </Button>
        </div>
      </form>

      <p className="mt-16 max-w-sm text-center text-xs text-fg/50">
        Changing your password doesn&apos;t sign out the CLI. To sign a machine
        out, revoke it under Devices.
      </p>
    </div>
  );
}
