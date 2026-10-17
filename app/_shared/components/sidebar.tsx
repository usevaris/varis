"use client";

import { useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { browserClient } from "@/lib/supabase/client";
import {
  type Profile,
  profileQuery,
  type Workspace,
  workspaceQuery,
  workspaceQueryKey,
} from "@/lib/queries/identity";
import { SettingsModal } from "./settings/settings-modal";
import Image from "next/image";
import {
  BookOpen,
  BotIcon,
  Box,
  CreditCardIcon,
  CreditCardReaderIcon,
  KeyRound,
  LayoutDashboardIcon,
  LifeBuoy,
  type LucideIcon,
  MessageSquareText,
  Terminal,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { formatFullName } from "@/lib/format";
import { COMMUNITY_URL, DOCS_PATH, FEEDBACK_URL } from "@/lib/constants";

const RENAME_DEBOUNCE_MS = 500;

export function Sidebar() {
  const { data: workspace } = workspaceQuery();
  const { data: profile } = profileQuery();
  const [profileOpen, setProfileOpen] = useState(false);

  return (
    <div className="h-full p-1">
      <aside className="sticky top-0 flex h-full w-60 shrink-0 rounded-xl p-0.5 border border-fg/8 flex-col gap-3">
        <WorkspaceHeader workspace={workspace} />
        <SidebarItems />
        <SidebarFooter
          profile={profile}
          onOpenProfile={() => setProfileOpen(true)}
        />
        <SettingsModal
          open={profileOpen}
          onClose={() => setProfileOpen(false)}
        />
      </aside>
    </div>
  );
}

const items = [
  {
    title: "Dashboard",
    href: "/dashboard",
    icon: <LayoutDashboardIcon size={16} />,
  },
  {
    title: "Services",
    href: "/services",
    icon: <Box size={16} />,
  },
  // {
  //   title: "Balances",
  //   href: "/balances",
  //   icon: <CreditCardIcon size={16} />,
  // },
  {
    title: "Transactions",
    href: "/transactions",
    icon: <CreditCardReaderIcon size={16} />,
  },
  {
    title: "Agents",
    href: "/agents",
    icon: <BotIcon size={16} />,
  },
  {
    title: "Developers",
    href: "/developer",
    icon: <Terminal size={16} />,
  },
];

function SidebarItems() {
  const pathName = usePathname();

  return (
    <div className="flex-1 px-2 h-full flex flex-col gap-0.5 overflow-y-auto">
      {items.map(({ title, href, icon }) => {
        const isSelected = pathName.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            className={[
              "text-sm flex gap-2.5 items-center py-2",
              isSelected
                ? "border-l-4 border-blue-500 px-2 bg-blue-500/5"
                : "px-3 hover:bg-fg/5",
            ].join(" ")}
          >
            <div className="text-fg/60">
              {icon}
            </div>
            {title}
          </Link>
        );
      })}
    </div>
  );
}

function WorkspaceHeader({ workspace }: { workspace: Workspace | undefined }) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const rename = useMutation({
    mutationFn: async (name: string) => {
      if (!workspace) return;
      const supabase = browserClient();
      const { error } = await supabase
        .from("owners")
        .update({ name })
        .eq("id", workspace.id);
      if (error) throw error;
    },
    onSuccess: (_data, name) => {
      queryClient.setQueryData(
        workspaceQueryKey,
        (prev: Workspace | undefined) => prev ? { ...prev, name } : prev,
      );
    },
    onError: () => {
      setValue(workspace?.name ?? "");
    },
  });

  function commit(next: string) {
    debounceRef.current = null;
    const trimmed = next.trim();
    if (trimmed.length > 0 && trimmed !== workspace?.name) {
      rename.mutate(trimmed);
    }
  }

  function handleChange(next: string) {
    setValue(next);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => commit(next), RENAME_DEBOUNCE_MS);
  }

  function startEditing() {
    setValue(workspace?.name ?? "");
    setEditing(true);
  }

  function stopEditing() {
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      commit(value);
    }
    setEditing(false);
  }

  useEffect(() => {
    if (editing) inputRef.current?.focus();
  }, [editing]);

  const displayName = workspace?.name ?? "";
  const initial = displayName.charAt(0).toUpperCase() || "?";

  return (
    <div className="flex items-center gap-2.5 rounded-xl focus-within:shadow-[inset_0_0_0_1px_rgb(59_130_246_/_20%)] px-2 py-2">
      <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-fg/10 text-sm font-semibold text-fg/60">
        {initial}
      </div>
      {editing
        ? (
          <input
            ref={inputRef}
            value={value}
            onChange={(e) => handleChange(e.target.value)}
            onBlur={stopEditing}
            placeholder="Untitled workspace"
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                inputRef.current?.blur();
              }
              if (e.key === "Escape") {
                setValue(workspace?.name ?? "");
                setEditing(false);
              }
            }}
            className="min-w-0 flex-1 border-0 bg-transparent p-0 text-sm font-medium text-fg outline-none"
          />
        )
        : (
          <button
            type="button"
            onClick={startEditing}
            className="min-w-0 flex-1 truncate text-left text-sm font-medium text-fg"
          >
            {displayName || "Untitled Workspace"}
          </button>
        )}
    </div>
  );
}

// Help, always one click away. Each opens in a new tab, so the dashboard
// stays where it was.
const HELP_LINKS: { label: string; href: string; icon: LucideIcon }[] = [
  { label: "Docs", href: DOCS_PATH, icon: BookOpen },
  { label: "Help", href: COMMUNITY_URL, icon: LifeBuoy },
  { label: "Feedback", href: FEEDBACK_URL, icon: MessageSquareText },
];

/**
 * The foot of the sidebar: the user's card, which opens settings, and the
 * help links beside it.
 */
function SidebarFooter({
  profile,
  onOpenProfile,
}: {
  profile: Profile | undefined;
  onOpenProfile: () => void;
}) {
  return (
    <div className="flex items-center gap-1 pr-1">
      <div className="min-w-0 flex-1">
        <UserCard profile={profile} onOpenProfile={onOpenProfile} />
      </div>
      {HELP_LINKS.map((link) => <HelpLink key={link.label} {...link} />)}
    </div>
  );
}

function HelpLink(
  { label, href, icon: Icon }: { label: string; href: string; icon: LucideIcon },
) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`${label} (opens in a new tab)`}
      className="group relative flex size-8 shrink-0 items-center justify-center rounded-lg text-fg/55 transition-colors hover:bg-fg/5 hover:text-fg focus-visible:bg-fg/5 focus-visible:text-fg"
    >
      <Icon size={16} />
      {/* A tooltip for sighted users; the aria-label speaks for it. */}
      <span
        aria-hidden
        className="pointer-events-none absolute bottom-full left-1/2 mb-2 -translate-x-1/2 whitespace-nowrap rounded-md bg-fg px-2 py-1 text-xs font-medium text-bg opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100"
      >
        {label}
      </span>
    </a>
  );
}

function UserCard({
  profile,
  onOpenProfile,
}: {
  profile: Profile | undefined;
  onOpenProfile: () => void;
}) {
  const name = formatFullName(profile?.first_name, profile?.last_name);
  const fullName = name || "Your account";
  const initial = (name.charAt(0) || "?").toUpperCase();

  return (
    <button
      type="button"
      onClick={onOpenProfile}
      className="flex w-full min-w-0 items-center gap-3 px-1 py-1 hover:shadow-[inset_0_0_0_1px_rgb(59_130_246_/_20%)] rounded-xl text-left cursor-pointer"
    >
      <Avatar photo={profile?.photo} initial={initial} />
      <span className="min-w-0 flex-1 truncate text-sm font-medium text-fg">
        {fullName}
      </span>
    </button>
  );
}

function Avatar(
  { photo, initial }: { photo?: string | null; initial: string },
) {
  if (photo) {
    // Arbitrary, user-supplied URL: next/image would require allowlisting the
    // host, which defeats the point of letting someone paste any link.
    // eslint-disable-next-line @next/next/no-img-element
    return (
      <Image
        src={photo}
        alt=""
        width={24}
        height={24}
        className="h-6 w-6 shrink-0 rounded-full object-cover"
      />
    );
  }

  return (
    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-fg/5 text-xs font-semibold text-fg">
      {initial}
    </div>
  );
}
