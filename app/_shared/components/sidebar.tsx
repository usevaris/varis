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
  MessageSquareText,
  Terminal,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { formatFullName } from "@/lib/format";
import { COMMUNITY_URL, DOCS_PATH, FEEDBACK_URL, X_URL } from "@/lib/constants";

const RENAME_DEBOUNCE_MS = 500;

export function Sidebar() {
  const { data: workspace } = workspaceQuery();
  const { data: profile } = profileQuery();
  const [profileOpen, setProfileOpen] = useState(false);

  return (
    <div className="h-full p-1">
      <aside className="sticky top-0 flex h-full w-60 shrink-0 p-0.5 border border-fg/8 flex-col gap-3">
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
            // The selected page sits on a raised fill, and its icon takes
            // the brand's orange: orange marks the active state, nothing else.
            className={[
              "text-sm flex gap-2.5 items-center px-3 py-2 transition-colors duration-[80ms]",
              isSelected ? "bg-fg/5 font-medium" : "text-fg/70 hover:bg-fg/5 hover:text-fg",
            ].join(" ")}
          >
            <div className={isSelected ? "text-brand" : "text-fg/60"}>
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
    <div className="flex items-center gap-2.5 border border-transparent px-2 py-2 focus-within:border-brand">
      <div className="flex h-6 w-6 shrink-0 items-center justify-center bg-fg/10 text-sm font-medium text-fg/60">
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
const HELP_LINKS: { label: string; href: string; icon: React.ReactNode }[] = [
  { label: "Docs", href: DOCS_PATH, icon: <BookOpen size={16} /> },
  { label: "Help", href: COMMUNITY_URL, icon: <LifeBuoy size={16} /> },
  { label: "Feedback", href: FEEDBACK_URL, icon: <MessageSquareText size={16} /> },
  { label: "Varis on X", href: X_URL, icon: <XMark /> },
];

const FOOTER_BUTTON =
  "group relative flex size-8 shrink-0 cursor-pointer items-center justify-center text-fg/55 transition-colors hover:bg-fg/5 hover:text-fg focus-visible:bg-fg/5 focus-visible:text-fg";

/**
 * The foot of the sidebar: the user's avatar on the left, which opens
 * account settings, and the help links on the right. The space between
 * leaves room for more quick links later.
 */
function SidebarFooter({
  profile,
  onOpenProfile,
}: {
  profile: Profile | undefined;
  onOpenProfile: () => void;
}) {
  const name = formatFullName(profile?.first_name, profile?.last_name);
  const initial = (name.charAt(0) || "?").toUpperCase();

  return (
    <div className="flex items-center justify-between px-1 pb-1">
      <button
        type="button"
        onClick={onOpenProfile}
        aria-label="Account settings"
        className={FOOTER_BUTTON}
      >
        <Avatar photo={profile?.photo} initial={initial} />
        <Tooltip label="Account settings" align="start" />
      </button>
      <div className="flex items-center gap-0.5">
        {HELP_LINKS.map((link) => (
          <a
            key={link.label}
            href={link.href}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`${link.label} (opens in a new tab)`}
            className={FOOTER_BUTTON}
          >
            {link.icon}
            <Tooltip label={link.label} />
          </a>
        ))}
      </div>
    </div>
  );
}

/**
 * A label above a footer button, shown on hover and keyboard focus. For
 * sighted users only; each button's aria-label speaks for it. `start` lines
 * it up with the button's left edge, for the button at the sidebar's edge.
 */
function Tooltip(
  { label, align = "center" }: { label: string; align?: "center" | "start" },
) {
  return (
    <span
      aria-hidden
      className={`pointer-events-none absolute bottom-full mb-2 whitespace-nowrap bg-fg px-2 py-1 text-xs font-medium text-bg opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100 ${align === "start" ? "left-0" : "left-1/2 -translate-x-1/2"}`}
    >
      {label}
    </span>
  );
}

/** X's mark. lucide-react no longer ships brand icons. */
function XMark() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className="size-[14px]" fill="currentColor">
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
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
        className="h-6 w-6 shrink-0 object-cover"
      />
    );
  }

  return (
    <div className="flex h-8 w-8 shrink-0 items-center justify-center bg-fg/5 text-xs font-medium text-fg">
      {initial}
    </div>
  );
}
