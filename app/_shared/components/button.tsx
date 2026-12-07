"use client";

import Link from "next/link";
import { Children } from "react";
import type { ButtonHTMLAttributes, MouseEventHandler, ReactNode } from "react";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

// Square, per the brand. Every variant carries a 1px border, transparent
// where it shouldn't show, so they all sit at the same height side by side.
const BASE_STYLES =
  "inline-flex items-center justify-center gap-2 border font-medium transition-colors duration-[80ms] cursor-pointer whitespace-nowrap disabled:pointer-events-none disabled:opacity-50";

export type ButtonSize = "default" | "small";

const SIZE_STYLES: Record<ButtonSize, string> = {
  default: "px-5 py-2.5 text-sm",
  /** Inside something small, such as a popover. */
  small: "px-3 py-1.5 text-xs",
};

const VARIANT_STYLES: Record<ButtonVariant, string> = {
  /** The one action a screen exists for, such as Publish or Pay. Text on
   * orange is always graphite, never white. */
  primary: "border-transparent bg-brand text-on-brand hover:bg-brand-hover",
  secondary: "border-line-strong bg-bg text-fg hover:bg-fg/5",
  ghost: "border-transparent text-fg hover:bg-fg/5",
  /** Confirms something that can't be undone, such as removing a card. */
  danger: "border-transparent bg-danger text-white hover:bg-danger/90",
};

export interface ButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onClick"> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  href?: string;
  onClick?: MouseEventHandler<HTMLElement>;
  children: ReactNode;
}

/**
 * Wraps bare text in a span. Browser translation replaces text nodes with
 * `<font>` elements, so React can't insert a sibling such as a pending
 * Loader before the original node and the page crashes.
 */
function wrapTextInSpans(children: ReactNode) {
  return Children.map(
    children,
    (child) =>
      typeof child === "string" || typeof child === "number"
        ? <span>{child}</span>
        : child,
  );
}

/**
 * Renders a Link when `href` is given (even alongside `onClick`), otherwise
 * a plain button. `onClick` alone renders a button.
 */
export function Button({
  variant = "primary",
  size = "default",
  href,
  onClick,
  className,
  children,
  type = "button",
  disabled,
  ...rest
}: ButtonProps) {
  const classes = [
    BASE_STYLES,
    SIZE_STYLES[size],
    VARIANT_STYLES[variant],
    className,
  ]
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
        {wrapTextInSpans(children)}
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
      {wrapTextInSpans(children)}
    </button>
  );
}
