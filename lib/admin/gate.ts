import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { adminClient } from "@/lib/supabase/admin";
import { serverClient } from "@/lib/supabase/server";
import { reportError } from "@/lib/error-reporting";

/**
 * The signed-in user's ID when they are a platform admin. Anyone else goes
 * quietly to /a/dashboard: no message, no error page.
 *
 * This decides the redirect only. What protects the data is the database:
 * every admin_ function checks arg_user_id against private.platform_admins
 * itself, because a layout and its page render in parallel.
 *
 * Wrapped in cache() so the layout and the page share one check per request.
 */
export const requirePlatformAdmin = cache(
  async (): Promise<{ userId: string }> => {
    const supabase = await serverClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    let isAdmin = false;
    if (user) {
      const { data, error } = await adminClient().rpc("is_platform_admin", {
        arg_user_id: user.id,
      });
      if (error) {
        reportError(error, {
          where: "admin.require_platform_admin",
          userId: user.id,
        });
      } else {
        isAdmin = data === true;
      }
    }

    // redirect() works by throwing, so it stays outside any try/catch.
    if (!user || !isAdmin) redirect("/a/dashboard");

    return { userId: user.id };
  },
);
