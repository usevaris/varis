import { browserClient } from "@/lib/supabase/client";

export const workspaceQueryKey = ["workspace"] as const;
export const profileQueryKey = ["profile"] as const;

export interface Workspace {
  id: string;
  name: string;
}

export interface Profile {
  first_name: string | null;
  last_name: string | null;
  photo: string | null;
}

export async function fetchWorkspace(): Promise<Workspace> {
  const supabase = browserClient();
  const { data, error } = await supabase
    .from("owners")
    .select("id, name")
    .single();

  if (error) throw error;
  return data;
}

export async function fetchProfile(): Promise<Profile> {
  const supabase = browserClient();
  const { data, error } = await supabase
    .from("users")
    .select("first_name, last_name, photo")
    .single();

  if (error) throw error;
  return data;
}
