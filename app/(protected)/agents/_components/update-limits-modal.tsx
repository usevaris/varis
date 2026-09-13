"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Modal } from "@/app/_shared/components/modal";
import { Button } from "@/app/_shared/components/button";
import { TextField } from "@/app/_shared/components/inputs";
import { showToast } from "@/app/_shared/components/toast";
import { useUpdateAgentLimits } from "@/lib/queries/agent";

export function UpdateLimitsModal({
  open,
  onClose,
  agentId,
  dailyCreditLimit,
  perCallCreditLimit,
}: {
  open: boolean;
  onClose: () => void;
  agentId: string;
  dailyCreditLimit: number | null;
  perCallCreditLimit: number | null;
}) {
  const [daily, setDaily] = useState(dailyCreditLimit?.toString() ?? "");
  const [perCall, setPerCall] = useState(perCallCreditLimit?.toString() ?? "");
  const mutation = useUpdateAgentLimits(agentId);

  // Reset the form from the latest props whenever the modal opens, during
  // render rather than an effect (mirrors ProfileModal's reset pattern).
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setDaily(dailyCreditLimit?.toString() ?? "");
      setPerCall(perCallCreditLimit?.toString() ?? "");
      mutation.reset();
    }
  }

  async function submit() {
    try {
      await mutation.mutateAsync({
        dailyCreditLimit: daily.trim() === "" ? null : Number(daily),
        perCallCreditLimit: perCall.trim() === "" ? null : Number(perCall),
      });
      showToast("success", "Limits updated");
      onClose();
    } catch {
      // Surfaced below via mutation.isError.
    }
  }

  return (
    <Modal open={open} onClose={onClose}>
      <div className="max-w-md w-full shrink-0 rounded-3xl border border-fg/8 bg-bg p-6 shadow-xl">
        <h2 className="text-lg font-semibold">Update limits</h2>
        <p className="mt-1 text-sm text-fg/60">
          Leave a field blank for no limit.
        </p>

        <div className="mt-6 flex gap-4">
          <TextField
            label="Per request"
            value={perCall}
            onChange={(e) => setPerCall(e.target.value)}
            type="number"
            helperText={!perCall
              ? undefined
              : `~${(Number(perCall) / 10000).toFixed(2)} USD`}
            placeholder="2000"
          />
          <TextField
            label="Per day"
            value={daily}
            onChange={(e) => setDaily(e.target.value)}
            type="number"
            helperText={!daily
              ? undefined
              : `~${(Number(daily) / 10000).toFixed(2)} USD`}
            placeholder="2000"
          />
        </div>

        {mutation.isError && (
          <p className="mt-3 text-sm text-red-600">
            Could not update limits. Try again.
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
