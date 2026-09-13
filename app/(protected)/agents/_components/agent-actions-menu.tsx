"use client";

import { useEffect, useRef, useState } from "react";
import { EllipsisVertical } from "lucide-react";
import { showToast } from "@/app/_shared/components/toast";
import {
  type CategoryScope,
  type ServiceCategory,
  useRevokeAgent,
} from "@/lib/queries/agent";
import { UpdateLimitsModal } from "./update-limits-modal";
import { UpdateCategoriesModal } from "./update-categories-modal";

export function AgentActionsMenu({
  agentId,
  dailyCreditLimit,
  perCallCreditLimit,
  categoryScope,
  selectedCategorySlugs,
  allCategories,
  revoked,
}: {
  agentId: string;
  dailyCreditLimit: number | null;
  perCallCreditLimit: number | null;
  categoryScope: CategoryScope;
  selectedCategorySlugs: string[];
  allCategories: ServiceCategory[];
  revoked: boolean;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [limitsOpen, setLimitsOpen] = useState(false);
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const revokeMutation = useRevokeAgent(agentId);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;

    function handleClickOutside(e: MouseEvent) {
      if (!menuRef.current?.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    }

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [menuOpen]);

  async function handleRevoke() {
    setMenuOpen(false);
    if (
      !window.confirm("Revoke this agent? It will stop working immediately.")
    ) {
      return;
    }

    try {
      await revokeMutation.mutateAsync();
      showToast("success", "Agent revoked");
    } catch {
      showToast("error", "Could not revoke the agent. Try again.");
    }
  }

  if (revoked) return null;

  return (
    <>
      <div className="relative shrink-0" ref={menuRef}>
        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          aria-label="Agent actions"
          className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-fg/5"
        >
          <EllipsisVertical className="h-4 w-4" />
        </button>

        {menuOpen && (
          <div className="absolute right-0 top-full z-10 mt-1 w-48 rounded-xl border border-fg/8 bg-bg overflow-hidden shadow-lg">
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setLimitsOpen(true);
              }}
              className="w-full px-3 py-2 cursor-pointer text-left text-sm hover:bg-fg/5"
            >
              Update limits
            </button>
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setCategoriesOpen(true);
              }}
              className="w-full px-3 py-2 cursor-pointer text-left text-sm hover:bg-fg/5"
            >
              Update categories
            </button>
            <button
              type="button"
              onClick={handleRevoke}
              disabled={revoked || revokeMutation.isPending}
              className="w-full px-3 py-2 text-left cursor-pointer text-sm hover:text-red-500 hover:bg-red-500/5 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {"Revoke"}
            </button>
          </div>
        )}
      </div>

      <UpdateLimitsModal
        open={limitsOpen}
        onClose={() => setLimitsOpen(false)}
        agentId={agentId}
        dailyCreditLimit={dailyCreditLimit}
        perCallCreditLimit={perCallCreditLimit}
      />

      <UpdateCategoriesModal
        open={categoriesOpen}
        onClose={() => setCategoriesOpen(false)}
        agentId={agentId}
        categoryScope={categoryScope}
        selectedCategorySlugs={selectedCategorySlugs}
        allCategories={allCategories}
      />
    </>
  );
}
