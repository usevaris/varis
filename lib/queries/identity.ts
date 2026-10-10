import { browserClient } from "@/lib/supabase/client";
import { useQuery } from "@tanstack/react-query";

export const workspaceQueryKey = ["workspace"] as const;
export const profileQueryKey = ["profile"] as const;

export interface Workspace {
  id: string;
  name: string;
}

export interface Profile {
  id: string;
  first_name: string | null;
  last_name: string | null;
  photo: string | null;
}

/**
 * The signed-in user's owner. Read through members, never from owners alone:
 * the owners policy also shows every owner with a published service, so an
 * unfiltered owners select returns more than one row once anyone else
 * publishes. One membership per user in the MVP; the oldest wins.
 */
export async function fetchWorkspace(): Promise<Workspace> {
  const supabase = browserClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Not signed in.");

  const { data, error } = await supabase
    .from("members")
    .select("owner:owners!inner ( id, name )")
    .eq("user_id", user.id)
    .order("created_at")
    .limit(1)
    .single<{ owner: Workspace }>();

  if (error) throw error;
  return data.owner;
}

async function fetchProfile(): Promise<Profile> {
  const supabase = browserClient();
  const { data, error } = await supabase
    .from("users")
    .select("id, first_name, last_name, photo")
    .single();

  if (error) throw error;
  return data;
}

export function workspaceQuery() {
  return useQuery({
    queryKey: workspaceQueryKey,
    queryFn: fetchWorkspace,
  });
}

export function profileQuery() {
  return useQuery({
    queryKey: profileQueryKey,
    queryFn: fetchProfile,
  });
}
