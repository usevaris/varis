import "server-only";
import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const SECRET_KEY = process.env.SUPABASE_SECRET_KEY!;

// Service role client. Bypasses row-level security entirely, so it may only
// be used from trusted server code (route handlers, server actions) that has
// already resolved the acting user through a session-bound client.
export function adminClient() {
  return createClient(SUPABASE_URL, SECRET_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
