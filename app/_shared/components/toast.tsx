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
  error: "text-danger",
  success: "text-success",
  info: "text-info",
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
          // Sonner rounds toasts with its own CSS; the brand's corners are square.
          toast: "!rounded-none !bg-bg !text-fg !border !border-fg/10",
          description: "!text-fg/60",
        },
      }}
    />
  );
}
