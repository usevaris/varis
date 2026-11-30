"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/app/_shared/components/button";
import { ConfirmModal } from "@/app/_shared/components/confirm-modal";
import { showToast } from "@/app/_shared/components/toast";
import {
  type ServiceDetail,
  useDeleteDraftService,
  useUpdateServiceStatus,
} from "@/lib/queries/services";
import { CreateServiceModal } from "./create-service-modal";

type Confirmation = "disable" | "enable" | "delete" | null;

export function ServiceActionsBar({ service }: { service: ServiceDetail }) {
  const router = useRouter();
  const [editOpen, setEditOpen] = useState(false);
  const [confirmation, setConfirmation] = useState<Confirmation>(null);
  const updateStatus = useUpdateServiceStatus(service.id);
  const deleteDraft = useDeleteDraftService();

  async function handleConfirm() {
    if (confirmation === "disable") {
      try {
        await updateStatus.mutateAsync("disabled");
        showToast("success", "Service disabled");
        setConfirmation(null);
      } catch {
        showToast("error", "Could not disable the service. Try again.");
      }
    } else if (confirmation === "enable") {
      try {
        await updateStatus.mutateAsync("published");
        showToast("success", "Service re-enabled");
        setConfirmation(null);
      } catch {
        showToast("error", "Could not re-enable the service. Try again.");
      }
    } else if (confirmation === "delete") {
      try {
        await deleteDraft.mutateAsync(service.id);
        showToast("neutral", "Draft deleted");
        setConfirmation(null);
        router.push("/a/services");
      } catch {
        showToast("error", "Could not delete the draft. Try again.");
      }
    }
  }

  return (
    <div className="flex items-center gap-2 shrink-0">
      {service.status === "draft" && (
        <Button
          variant="ghost"
          onClick={() => setConfirmation("delete")}
          className="text-danger hover:bg-danger/10"
        >
          Delete
        </Button>
      )}
      {service.status === "published" && (
        <Button
          variant="ghost"
          onClick={() => setConfirmation("disable")}
          className="text-danger hover:bg-danger/10"
        >
          Disable
        </Button>
      )}
      {service.status === "disabled" && (
        <Button variant="secondary" onClick={() => setConfirmation("enable")}>
          Re-enable
        </Button>
      )}

      <Button variant="secondary" onClick={() => setEditOpen(true)}>
        Edit
      </Button>

      <CreateServiceModal
        editingService={service}
        open={editOpen}
        onClose={() => setEditOpen(false)}
        onDeleted={() => router.push("/a/services")}
      />

      <ConfirmModal
        open={confirmation === "disable"}
        onClose={() => setConfirmation(null)}
        onConfirm={handleConfirm}
        title="Disable this service?"
        description="Agents will no longer be able to find or invoke it. Requests already in flight will still finish; future invocations are blocked until you re-enable it."
        confirmLabel="Disable"
        tone="danger"
        isLoading={updateStatus.isPending}
      />
      <ConfirmModal
        open={confirmation === "enable"}
        onClose={() => setConfirmation(null)}
        onConfirm={handleConfirm}
        title="Re-enable this service?"
        description="Agents will be able to find and invoke it again."
        confirmLabel="Re-enable"
        isLoading={updateStatus.isPending}
      />
      <ConfirmModal
        open={confirmation === "delete"}
        onClose={() => setConfirmation(null)}
        onConfirm={handleConfirm}
        title="Delete this draft?"
        description="This can't be undone."
        confirmLabel="Delete draft"
        tone="danger"
        isLoading={deleteDraft.isPending}
      />
    </div>
  );
}
