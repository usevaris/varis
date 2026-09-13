"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Modal } from "@/app/_shared/components/modal";
import { Button } from "@/app/_shared/components/button";
import { TextField } from "@/app/_shared/components/inputs";
import { showToast } from "@/app/_shared/components/toast";
import { updateAgentLimitsAction } from "../actions";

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
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reset the form from the latest props whenever the modal opens, during
  // render rather than an effect (mirrors ProfileModal's reset pattern).
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setDaily(dailyCreditLimit?.toString() ?? "");
      setPerCall(perCallCreditLimit?.toString() ?? "");
      setError(null);
    }
  }

  async function submit() {
    setPending(true);
    setError(null);

    const result = await updateAgentLimitsAction({
      agentId,
      dailyCreditLimit: daily.trim() === "" ? null : Number(daily),
      perCallCreditLimit: perCall.trim() === "" ? null : Number(perCall),
    });

    setPending(false);

    if (!result.ok) {
      setError(result.error);
      return;
    }

    showToast("success", "Limits updated");
    onClose();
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

        {error && <p className="mt-3 text-sm text-red-600">{error}</p>}

        <div className="mt-6 flex justify-end gap-2">
          <Button onClick={onClose} variant="secondary" disabled={pending}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={pending}>
            {pending && <Loader2 className="h-4 w-4 animate-spin" />}
            Save
          </Button>
        </div>
      </div>
    </Modal>
  );
}
