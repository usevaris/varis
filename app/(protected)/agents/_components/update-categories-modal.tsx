"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Modal } from "@/app/_shared/components/modal";
import { Button } from "@/app/_shared/components/button";
import { showToast } from "@/app/_shared/components/toast";
import {
  type CategoryScope,
  type ServiceCategory,
  useUpdateAgentCategories,
} from "@/lib/queries/agent";

export type { ServiceCategory };

export function UpdateCategoriesModal({
  open,
  onClose,
  agentId,
  categoryScope,
  selectedCategorySlugs,
  allCategories,
}: {
  open: boolean;
  onClose: () => void;
  agentId: string;
  categoryScope: CategoryScope;
  selectedCategorySlugs: string[];
  allCategories: ServiceCategory[];
}) {
  const [scope, setScope] = useState<CategoryScope>(categoryScope);
  const [selected, setSelected] = useState<Set<string>>(
    new Set(selectedCategorySlugs),
  );
  const mutation = useUpdateAgentCategories(agentId);

  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setScope(categoryScope);
      setSelected(new Set(selectedCategorySlugs));
      mutation.reset();
    }
  }

  function toggle(slug: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(slug)) {
        next.delete(slug);
      } else {
        next.add(slug);
      }
      return next;
    });
  }

  async function submit() {
    try {
      await mutation.mutateAsync({
        categoryScope: scope,
        categorySlugs: Array.from(selected),
      });
      showToast("success", "Categories updated");
      onClose();
    } catch {
      // Surfaced below via mutation.isError.
    }
  }

  return (
    <Modal open={open} onClose={onClose}>
      <div className="max-w-md w-full shrink-0 rounded-3xl border border-fg/8 bg-bg p-6 shadow-xl">
        <h2 className="text-lg font-semibold">Update categories</h2>
        <p className="mt-1 text-sm text-fg/60">
          Which categories can this agent invoke?
        </p>

        <div className="mt-6 flex flex-col gap-3">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              checked={scope === "all"}
              onChange={() => setScope("all")}
            />
            All categories
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              checked={scope === "listed"}
              onChange={() => setScope("listed")}
            />
            Specific categories
          </label>

          {scope === "listed" && (
            <div className="ml-6 mt-1 flex flex-col gap-2 max-h-60 overflow-y-auto">
              {allCategories.map((category) => (
                <label
                  key={category.slug}
                  className="flex items-center gap-2 text-sm text-fg/80"
                >
                  <input
                    type="checkbox"
                    checked={selected.has(category.slug)}
                    onChange={() => toggle(category.slug)}
                  />
                  {category.label}
                </label>
              ))}
            </div>
          )}
        </div>

        {mutation.isError && (
          <p className="mt-3 text-sm text-red-600">
            Could not update categories. Try again.
          </p>
        )}

        <div className="mt-6 flex justify-end gap-2">
          <Button
            onClick={onClose}
            variant="secondary"
            disabled={mutation.isPending}
          >
            Cancel
          </Button>
          <Button onClick={submit} disabled={mutation.isPending}>
            {mutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            Save
          </Button>
        </div>
      </div>
    </Modal>
  );
}
