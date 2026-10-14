import { serverClient } from "@/lib/supabase/server";
import { formatFullName } from "@/lib/format";

/**
 * Who is about to grant access: name, email, and avatar, top right. Someone
 * with more than one Varis account checks this before approving, because the
 * grant goes to whichever account is signed in.
 */
export async function SignedInAccount() {
  const supabase = await serverClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;

  const { data: profile } = await supabase
    .from("users")
    .select("email, first_name, last_name, photo")
    .eq("id", user.id)
    .maybeSingle<{
      email: string;
      first_name: string | null;
      last_name: string | null;
      photo: string | null;
    }>();

  const email = profile?.email ?? user.email ?? "";
  const name = formatFullName(profile?.first_name, profile?.last_name);
  const initial = (name || email).charAt(0).toUpperCase() || "?";

  return (
    <div className="flex min-w-0 items-center gap-3">
      <div className="hidden min-w-0 text-right sm:block">
        {name && <p className="truncate text-sm font-medium text-fg">{name}</p>}
        <p className="truncate text-xs text-fg/50">{email}</p>
      </div>
      {profile?.photo
        ? (
          // A user-supplied URL from any host, so a plain img: next/image
          // would need every host allowlisted.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={profile.photo}
            alt=""
            className="h-8 w-8 shrink-0 rounded-full object-cover"
          />
        )
        : (
          <div
            title={email}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-fg/5 text-xs font-semibold text-fg"
          >
            {initial}
          </div>
        )}
    </div>
  );
}
