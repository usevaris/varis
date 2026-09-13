"use client";

import { useEffect, useRef, useState } from "react";
import { EllipsisVertical } from "lucide-react";
import { showToast } from "@/app/_shared/components/toast";
import { revokeAgentAction } from "../actions";
import { UpdateLimitsModal } from "./update-limits-modal";
import { UpdateCategoriesModal, type ServiceCategory } from "./update-categories-modal";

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
  categoryScope: "all" | "listed";
  selectedCategorySlugs: string[];
  allCategories: ServiceCategory[];
  revoked: boolean;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [limitsOpen, setLimitsOpen] = useState(false);
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const [revoking, setRevoking] = useState(false);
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
    if (!window.confirm("Revoke this agent? It will stop working immediately.")) {
      return;
    }

    setRevoking(true);
    const result = await revokeAgentAction(agentId);
    setRevoking(false);

    if (!result.ok) {
      showToast("error", result.error);
      return;
    }

    showToast("success", "Agent revoked");
  }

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
          <div className="absolute right-0 top-full z-10 mt-1 w-48 rounded-xl border border-fg/8 bg-bg py-1 shadow-lg">
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setLimitsOpen(true);
              }}
              className="w-full px-3 py-2 text-left text-sm hover:bg-fg/5"
            >
              Update limits
            </button>
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setCategoriesOpen(true);
              }}
              className="w-full px-3 py-2 text-left text-sm hover:bg-fg/5"
            >
              Update categories
            </button>
            <button
              type="button"
              onClick={handleRevoke}
              disabled={revoked || revoking}
              className="w-full px-3 py-2 text-left text-sm text-red-500 hover:bg-red-500/10 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {revoked ? "Already revoked" : "Revoke"}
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
