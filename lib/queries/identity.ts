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

async function fetchWorkspace(): Promise<Workspace> {
  const supabase = browserClient();
  const { data, error } = await supabase
    .from("owners")
    .select("id, name")
    .single();

  if (error) throw error;
  return data;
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
