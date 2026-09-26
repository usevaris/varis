"use client";

import { type SubmitEvent, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { Camera } from "lucide-react";
import { browserClient } from "@/lib/supabase/client";
import {
  type Profile,
  profileQuery,
  profileQueryKey,
} from "@/lib/queries/identity";
import { deleteAccountAction } from "@/app/(protected)/dashboard/actions";
import { Button } from "../button";
import { TextField } from "../inputs";
import { PaneHeading } from "./pane-heading";

/** Name, sign out, and account deletion. Moved from the old profile modal. */
export function ProfilePane() {
  const router = useRouter();
  const queryClient = useQueryClient();
  // The sidebar keeps this query warm for the user card, so the form starts
  // from cache. The modal unmounts its panes when closed, so every open
  // starts fresh from the latest profile.
  const { data: profile } = profileQuery();

  const [firstName, setFirstName] = useState(profile?.first_name ?? "");
  const [lastName, setLastName] = useState(profile?.last_name ?? "");
  const [signingOut, setSigningOut] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  const save = useMutation({
    mutationFn: async (next: Omit<Profile, "id" | "photo">) => {
      const { error } = await browserClient().auth.updateUser({
        data: { first_name: next.first_name, last_name: next.last_name },
      });
      if (error) throw error;
    },
    onSuccess: (_data, next) => {
      queryClient.setQueryData(
        profileQueryKey,
        (prev: Profile | undefined) => prev ? { ...prev, ...next } : prev,
      );
      setSaved(true);
    },
    onError: () => setError("Couldn't save your profile. Try again."),
  });

  const initials = [firstName, lastName]
    .map((name) => name.trim().charAt(0).toUpperCase())
    .join("") || "?";

  function handleSubmit(e: SubmitEvent) {
    e.preventDefault();
    setError(null);
    setSaved(false);
    save.mutate({
      first_name: firstName.trim() || null,
      last_name: lastName.trim() || null,
    });
  }

  async function handleSignOut() {
    setSigningOut(true);
    await browserClient().auth.signOut();
    router.push("/sign-in");
  }

  async function handleDelete() {
    if (!window.confirm("Delete your account? This can't be undone.")) return;
    setDeleting(true);
    setError(null);

    const result = await deleteAccountAction();
    if (result?.error) {
      setError(result.error);
      setDeleting(false);
      return;
    }

    await browserClient().auth.signOut();
    router.push("/");
  }

  return (
    <div className="flex w-full items-center flex-col">
      <div className="w-full max-w-md">
        <PaneHeading title="Profile" description="How you appear in Varis." />
      </div>

      <form
        onSubmit={handleSubmit}
        className="mt-16 flex flex-col max-w-md w-full items-center gap-6 sm:flex-row"
      >
        <div className="relative h-36 w-36 sm:mb-10 shrink-0">
          <div className="flex h-36 w-36 items-center justify-center rounded-full bg-fg/5 text-3xl font-semibold text-fg/50">
            {initials}
          </div>
          {/* No storage backend for photos yet. */}
          <button
            type="button"
            disabled
            aria-label="Change photo"
            onClick={() => avatarInputRef.current?.click()}
            className="absolute -bottom-1 -right-1 flex h-12 w-12 items-center justify-center rounded-full border border-fg/8 bg-bg text-fg/60 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Camera size={26} />
          </button>
          <input
            ref={avatarInputRef}
            type="file"
            accept="image/*"
            disabled
            className="hidden"
          />
        </div>
        <div className="flex w-full flex-col gap-3">
          <TextField
            label="First name"
            value={firstName}
            onChange={(e) => {
              setFirstName(e.target.value);
              setSaved(false);
            }}
          />
          <TextField
            label="Last name"
            value={lastName}
            onChange={(e) => {
              setLastName(e.target.value);
              setSaved(false);
            }}
          />
          {error && <p className="text-xs text-red-500">{error}</p>}
          <div className="mt-2 flex items-center justify-end gap-3">
            {saved && <p className="text-xs text-fg/60">Saved</p>}
            <Button type="submit" disabled={save.isPending} className="py-2!">
              {save.isPending ? "Saving…" : "Save"}
            </Button>
          </div>
        </div>
      </form>

      <div className="mt-16 w-full max-w-md flex flex-col gap-6">
        <div className="flex items-center justify-between gap-6 px-2 text-sm text-fg/80">
          <p className="pl-2">Sign out of this browser</p>
          <Button
            variant="secondary"
            className="py-2!"
            onClick={handleSignOut}
            disabled={signingOut}
          >
            {signingOut ? "Signing out…" : "Sign out"}
          </Button>
        </div>
        <div className="flex items-center justify-between gap-6 rounded-2xl bg-red-500/10 px-2 py-2 text-sm text-fg/80">
          <p className="pl-2">Delete your account</p>
          <Button
            variant="ghost"
            onClick={handleDelete}
            disabled={deleting}
            className="py-1! text-red-500 hover:bg-red-500/10"
          >
            {deleting ? "Deleting…" : "Delete"}
          </Button>
        </div>
      </div>
    </div>
  );
}
