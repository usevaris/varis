"use client";

import { CheckCircle2, CircleAlert, Info, XCircle } from "lucide-react";
import { Toaster as SonnerToaster, toast as sonnerToast } from "sonner";

export type ToastState = "error" | "success" | "info" | "neutral";

const ICONS: Record<ToastState, typeof CheckCircle2> = {
  error: XCircle,
  success: CheckCircle2,
  info: Info,
  neutral: CircleAlert,
};

const ICON_STYLES: Record<ToastState, string> = {
  error: "text-red-500",
  success: "text-emerald-500",
  info: "text-blue-500",
  neutral: "text-fg/60",
};

/**
 * Fire-and-forget toast: showToast("success", "Saved changes").
 */
export function showToast(state: ToastState, message: string) {
  const Icon = ICONS[state];

  return sonnerToast(message, {
    icon: <Icon className={`size-5 ${ICON_STYLES[state]}`} />,
  });
}

/**
 * Mount once near the root layout; showToast() calls render into this.
 */
export function Toaster() {
  return (
    <SonnerToaster
      position="bottom-right"
      theme="system"
      toastOptions={{
        classNames: {
          toast: "!bg-bg !text-fg !border !border-fg/10 !shadow-lg !rounded-2xl",
          description: "!text-fg/60",
        },
      }}
    />
  );
}
