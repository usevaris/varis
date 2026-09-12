import { browserClient } from "@/lib/supabase/client";

const client = browserClient();

interface DashboardData {
  user: { firstName: string; lastName: string; photo: string | null };
  workspace: { name: string; id: string };
}

export default function DashboardController(): DashboardData | null {
  
  return null;
}
