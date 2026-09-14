"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { revokeDeveloperKeyAction } from "../actions";
import { developerKeysListQueryKey } from "@/lib/queries/developer";
import { ConfirmModal } from "@/app/_shared/components/confirm-modal";
import { showToast } from "@/app/_shared/components/toast";

export function RevokeDeveloperKeyModal({
  keyId,
  keyName,
  open,
  onClose,
}: {
  keyId: string | null;
  keyName: string | null;
  open: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [pending, setPending] = useState(false);

  async function handleConfirm() {
    if (!keyId) return;

    setPending(true);
    const result = await revokeDeveloperKeyAction({ keyId });
    setPending(false);

    if (!result.ok) {
      showToast("error", result.error);
      return;
    }

    queryClient.invalidateQueries({ queryKey: developerKeysListQueryKey });
    showToast("success", "Key revoked");
    onClose();
  }

  return (
    <ConfirmModal
      open={open}
      onClose={onClose}
      onConfirm={handleConfirm}
      title={`Revoke "${keyName}"?`}
      description="Anything (or anyone) using this key will immediately lose access. This can't be undone."
      confirmLabel="Revoke"
      tone="danger"
      isLoading={pending}
    />
  );
}
