"use client";

import { TriangleAlert } from "lucide-react";
import { Modal } from "./modal";
import { Button } from "./button";
import { Loader } from "@/app/_shared/components/loader";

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
      <div className="w-full shrink-0 border border-line bg-bg p-5">
        <div className="flex items-start gap-3">
          <div
            className={`flex h-9 w-9 shrink-0 items-center justify-center ${
              tone === "danger"
                ? "bg-danger/10 text-danger"
                : "bg-fg/8 text-fg/70"
            }`}
          >
            <TriangleAlert size={18} />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-medium">{title}</h2>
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
            variant={tone === "danger" ? "danger" : "primary"}
          >
            {isLoading && <Loader className="size-4" />}
            {confirmLabel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
