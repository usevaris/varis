"use client";

import Link from "next/link";
import type { ButtonHTMLAttributes, MouseEventHandler, ReactNode } from "react";

export type ButtonVariant =
  | "primary"
  | "secondary"
  | "ghost"
  | "accent"
  | "danger";

const BASE_STYLES =
  "inline-flex items-center justify-center gap-2 rounded-full px-5 py-2.5 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap disabled:pointer-events-none disabled:opacity-50";

const VARIANT_STYLES: Record<ButtonVariant, string> = {
  primary: "bg-fg text-bg hover:opacity-90",
  secondary: "border border-fg/8 text-fg hover:bg-fg/5",
  ghost: "text-fg hover:bg-fg/5",
  /** The one action a screen exists for, such as Pay. */
  accent: "bg-blue-500 text-white hover:bg-blue-600",
  /** Confirms something that can't be undone, such as removing a card. */
  danger: "bg-red-600 text-white hover:bg-red-700",
};

export interface ButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onClick"> {
  variant?: ButtonVariant;
  href?: string;
  onClick?: MouseEventHandler<HTMLElement>;
  children: ReactNode;
}

/**
 * Renders a Link when `href` is given (even alongside `onClick`), otherwise
 * a plain button. `onClick` alone renders a button.
 */
export function Button({
  variant = "primary",
  href,
  onClick,
  className,
  children,
  type = "button",
  disabled,
  ...rest
}: ButtonProps) {
  const classes = [BASE_STYLES, VARIANT_STYLES[variant], className]
    .filter(Boolean)
    .join(" ");

  if (href) {
    return (
      <Link
        href={href}
        onClick={onClick}
        aria-disabled={disabled}
        className={classes}
      >
        {children}
      </Link>
    );
  }

  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={classes}
      {...rest}
    >
      {children}
    </button>
  );
}
