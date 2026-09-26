"use client";

import { useState } from "react";
import { MonitorSmartphone, ShieldCheck, UserRound, X } from "lucide-react";
import { Modal } from "../modal";
import { ProfilePane } from "./profile-pane";
import { SecurityPane } from "./security-pane";
import { DevicesPane } from "./devices-pane";

const SECTIONS = [
  { id: "profile", label: "Profile", icon: UserRound },
  { id: "security", label: "Security", icon: ShieldCheck },
  { id: "devices", label: "Devices", icon: MonitorSmartphone },
] as const;

type SectionId = (typeof SECTIONS)[number]["id"];

export interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
}

/**
 * Account settings, opened from the user card at the foot of the sidebar.
 * Personal to the signed-in user, not the workspace: profile, password, and
 * the machines signed in to the CLI as them.
 */
export function SettingsModal({ open, onClose }: SettingsModalProps) {
  const [section, setSection] = useState<SectionId>("profile");

  // Back to Profile on each open, so the modal never reopens mid-task.
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) setSection("profile");
  }

  return (
    <Modal open={open} onClose={onClose} size="lg">
      <div className="flex h-full w-full overflow-hidden rounded-3xl border border-fg/5 bg-bg shadow-xl">
        <nav
          aria-label="Settings"
          className="flex w-48 shrink-0 flex-col gap-1 border-r border-fg/8 bg-fg/2 p-3"
        >
          <p className="px-3 pb-3 pt-2 text-xs font-medium text-fg/50">
            Settings
          </p>
          {SECTIONS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setSection(id)}
              aria-current={section === id ? "page" : undefined}
              className={`flex items-center gap-2 rounded-full px-3 py-2 text-left text-sm transition-colors ${
                section === id
                  ? "bg-fg/8 font-medium text-fg"
                  : "text-fg/70 hover:bg-fg/5"
              }`}
            >
              <Icon className="h-4 w-4" />
              {label}
            </button>
          ))}
        </nav>

        <div className="relative min-w-0 flex-1 overflow-y-auto p-8">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="absolute right-4 top-4 rounded-full p-2 hover:bg-fg/5"
          >
            <X className="h-5 w-5" />
          </button>
          {section === "profile" && <ProfilePane />}
          {section === "security" && <SecurityPane />}
          {section === "devices" && <DevicesPane />}
        </div>
      </div>
    </Modal>
  );
}
