"use client";

import { Loader2, TriangleAlert } from "lucide-react";
import { Modal } from "./modal";
import { Button } from "./button";

export interface ConfirmModalProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description: string;
  confirmLabel: string;
  isLoading?: boolean;
  /** "danger" reddens the icon and the confirm button. Defaults to neutral. */
  tone?: "danger" | "default";
}

/** Small confirmation dialog for actions that need an explicit "are you
 * sure" before they take effect — disabling a service, deleting a draft. */
export function ConfirmModal({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel,
  isLoading = false,
  tone = "default",
}: ConfirmModalProps) {
  return (
    <Modal open={open} onClose={onClose}>
      <div className="w-full shrink-0 rounded-3xl border border-fg/8 bg-bg p-5 shadow-xl">
        <div className="flex items-start gap-3">
          <div
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
              tone === "danger"
                ? "bg-red-500/10 text-red-600"
                : "bg-fg/8 text-fg/70"
            }`}
          >
            <TriangleAlert size={18} />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-semibold">{title}</h2>
            <p className="mt-2 text-sm text-fg/70">{description}</p>
          </div>
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={isLoading}>
            Cancel
          </Button>
          <Button
            onClick={onConfirm}
            disabled={isLoading}
            className={tone === "danger" ? "!bg-red-600 text-white" : ""}
          >
            {isLoading && <Loader2 className="h-4 w-4 animate-spin" />}
            {confirmLabel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
