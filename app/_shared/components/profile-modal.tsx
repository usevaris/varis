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
import { Button } from "./button";
import { TextField } from "./inputs";
import { Modal } from "./modal";

export interface ProfileModalProps {
  open: boolean;
  onClose: () => void;
}

export function ProfileModal({ open, onClose }: ProfileModalProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  // Sidebar already keeps this query warm for the user card, so this reads
  // straight from cache rather than firing its own fetch.
  const { data: profile } = profileQuery();

  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [photo, setPhoto] = useState("");
  const [signingOut, setSigningOut] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  // Reset the form from the latest profile whenever the modal transitions
  // from closed to open. Done during render (React's recommended way to
  // adjust state from a prop change) rather than in an effect.
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setFirstName(profile?.first_name ?? "");
      setLastName(profile?.last_name ?? "");
      setPhoto(profile?.photo ?? "");
      setError(null);
    }
  }

  const save = useMutation({
    mutationFn: async (next: Omit<Profile, "id">) => {
      const supabase = browserClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error("Not signed in");

      const { error } = await supabase.auth.updateUser({
        data: {
          first_name: next.first_name,
          last_name: next.last_name,
          photo: next.photo,
        },
      });

      if (error) throw error;
    },
    onSuccess: (_data, next) => {
      queryClient.setQueryData(
        profileQueryKey,
        (prev: Profile | undefined) => prev ? { ...prev, ...next } : prev,
      );
      onClose();
    },
    onError: () => setError("Couldn't save your profile. Try again."),
  });

  const initials = [firstName, lastName]
    .map((name) => name.trim().charAt(0).toUpperCase())
    .join("") || "?";

  function handleSubmit(e: SubmitEvent) {
    e.preventDefault();
    setError(null);
    save.mutate({
      first_name: firstName.trim() || null,
      last_name: lastName.trim() || null,
      photo: photo.trim() || null,
    });
  }

  async function handleAvatarUpload(file: File) {
    // Stub: no storage backend wired up yet.
    void file;
  }

  async function handleSignOut() {
    setSigningOut(true);
    const supabase = browserClient();
    await supabase.auth.signOut();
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
    <Modal open={open} onClose={onClose}>
      <div className="max-w-128 w-full shrink-0 flex flex-col rounded-3xl border border-fg/5 bg-bg p-6 shadow-xl">
        <h2 className="text-lg font-medium text-fg">Profile</h2>
        <form
          onSubmit={handleSubmit}
          className="mt-6 flex flex-col sm:flex-row gap-6"
        >
          <div className="relative h-32 w-32">
            <div className="flex h-32 w-32 items-center justify-center rounded-full bg-fg/5 text-4xl font-semibold text-fg/50">
              {initials}
            </div>
            <button
              type="button"
              disabled
              aria-label="Change photo"
              onClick={() => avatarInputRef.current?.click()}
              className="absolute -bottom-1 -right-1 flex h-10 w-10 items-center justify-center rounded-full border border-fg/8 bg-bg text-fg/60 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Camera size={16} />
            </button>
            <input
              ref={avatarInputRef}
              type="file"
              accept="image/*"
              disabled
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleAvatarUpload(file);
              }}
            />
          </div>
          <div className="flex flex-col gap-3 w-full">
            <TextField
              label="First name"
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
            />
            <TextField
              label="Last name"
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
            />
            {error && <p className="text-xs text-red-500">{error}</p>}
            <Button
              type="submit"
              disabled={save.isPending}
              className="mt-2 w-fit self-end py-2!"
            >
              {save.isPending ? "Saving…" : "Save"}
            </Button>
          </div>
        </form>
        <div className="mt-8 flex flex-col gap-2 pt-4">
          <div className="flex text-sm px-2 text-fg/80 items-center gap-6 justify-between">
            <p className="pl-2">
              Sign out of your account
            </p>
            <Button
              variant="secondary"
              className="py-2!"
              onClick={handleSignOut}
              disabled={signingOut}
            >
              {signingOut ? "Signing out…" : "Sign out"}
            </Button>
          </div>
          <div className="flex text-sm mt-6 text-fg/80 bg-red-500/10 px-2 py-2 rounded-2xl items-center gap-6 justify-between">
            <p className="pl-2">
              Delete your account
            </p>
            <Button
              variant="ghost"
              onClick={handleDelete}
              disabled={deleting}
              className="text-red-500 py-1! hover:bg-red-500/10"
            >
              {deleting ? "Deleting…" : "Delete"}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
