"use client";

import { type FormEvent, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { browserClient } from "@/lib/supabase/client";
import {
  fetchProfile,
  type Profile,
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
  const { data: profile } = useQuery({
    queryKey: profileQueryKey,
    queryFn: fetchProfile,
  });

  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [photo, setPhoto] = useState("");
  const [signingOut, setSigningOut] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
    mutationFn: async (next: Profile) => {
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
      queryClient.setQueryData(profileQueryKey, next);
      onClose();
    },
    onError: () => setError("Couldn't save your profile. Try again."),
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    save.mutate({
      first_name: firstName.trim() || null,
      last_name: lastName.trim() || null,
      photo: photo.trim() || null,
    });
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
      <div className="w-80 rounded-2xl border border-fg/8 bg-bg p-6 shadow-xl">
        <h2 className="text-lg font-medium text-fg">Profile</h2>
        <form onSubmit={handleSubmit} className="mt-6 flex flex-col gap-4">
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
          <TextField
            label="Photo URL"
            placeholder="https://…"
            value={photo}
            onChange={(e) => setPhoto(e.target.value)}
          />
          {error && <p className="text-xs text-red-500">{error}</p>}
          <Button type="submit" disabled={save.isPending} className="mt-2">
            {save.isPending ? "Saving…" : "Save"}
          </Button>
        </form>
        <div className="mt-6 flex flex-col gap-2 border-t border-fg/8 pt-4">
          <Button
            variant="secondary"
            onClick={handleSignOut}
            disabled={signingOut}
          >
            {signingOut ? "Signing out…" : "Sign out"}
          </Button>
          <Button
            variant="ghost"
            onClick={handleDelete}
            disabled={deleting}
            className="text-red-500 hover:bg-red-500/10"
          >
            {deleting ? "Deleting…" : "Delete my account"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
