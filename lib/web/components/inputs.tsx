"use client";

import { useId } from "react";
import type { InputHTMLAttributes, Ref, TextareaHTMLAttributes } from "react";

export type TextFieldType =
  | "text"
  | "email"
  | "password"
  | "number"
  | "date"
  | "tel"
  | "url"
  | "search";

const FIELD_STYLES =
  "w-full rounded-full border border-fg/8 bg-transparent px-5 py-2.5 text-sm text-fg outline-none placeholder:text-fg/40 focus:ring-1 focus:ring-blue-500/50 disabled:cursor-not-allowed disabled:opacity-50";

const ERROR_FIELD_STYLES = "border-red-500 focus:border-red-500";

function FieldLabel({
  id,
  label,
  required,
}: {
  id: string;
  label: string;
  required?: boolean;
}) {
  return (
    <label htmlFor={id} className="text-sm font-medium text-fg/70 ml-2">
      {label}
      {required && <span className="text-red-500">*</span>}
    </label>
  );
}

function FieldMessage({
  error,
  helperText,
}: {
  error?: string;
  helperText?: string;
}) {
  if (!error && !helperText) return null;
  return (
    <p className={`text-xs ${error ? "text-red-500" : "text-fg/60"}`}>
      {error ?? helperText}
    </p>
  );
}

interface BaseFieldProps {
  label?: string;
  error?: string;
  helperText?: string;
  wrapperClassName?: string;
}

export interface TextFieldProps
  extends BaseFieldProps, Omit<InputHTMLAttributes<HTMLInputElement>, "type"> {
  type?: TextFieldType;
  ref?: Ref<HTMLInputElement>;
}

export function TextField({
  label,
  error,
  helperText,
  wrapperClassName,
  className,
  id,
  type = "text",
  ref,
  ...props
}: TextFieldProps) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;

  return (
    <div className={`flex flex-col gap-1.5 ${wrapperClassName ?? ""}`}>
      {label && (
        <FieldLabel id={fieldId} label={label} required={props.required} />
      )}
      <input
        id={fieldId}
        type={type}
        ref={ref}
        aria-invalid={!!error}
        className={`${FIELD_STYLES} ${error ? ERROR_FIELD_STYLES : ""} ${
          className ?? ""
        }`}
        {...props}
      />
      <FieldMessage error={error} helperText={helperText} />
    </div>
  );
}

export interface TextareaFieldProps
  extends BaseFieldProps, TextareaHTMLAttributes<HTMLTextAreaElement> {
  ref?: Ref<HTMLTextAreaElement>;
}

export function TextareaField({
  label,
  error,
  helperText,
  wrapperClassName,
  className,
  id,
  ref,
  rows = 4,
  ...props
}: TextareaFieldProps) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;

  return (
    <div className={`flex flex-col gap-1.5 ${wrapperClassName ?? ""}`}>
      {label && (
        <FieldLabel id={fieldId} label={label} required={props.required} />
      )}
      <textarea
        id={fieldId}
        ref={ref}
        rows={rows}
        aria-invalid={!!error}
        className={`${FIELD_STYLES} resize-y ${
          error ? ERROR_FIELD_STYLES : ""
        } ${className ?? ""}`}
        {...props}
      />
      <FieldMessage error={error} helperText={helperText} />
    </div>
  );
}

// --- Validation ---

type ValidationRule = (value: string) => string | null;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Chainable, reusable validation rules for a single field's string value.
 *
 * @example
 * const emailValidator = new Validator().required().email();
 * const error = emailValidator.validate(email); // string | null
 */
export class Validator {
  private rules: ValidationRule[] = [];

  required(message = "This field is required"): this {
    this.rules.push((value) => (value.trim().length === 0 ? message : null));
    return this;
  }

  email(message = "Enter a valid email address"): this {
    this.rules.push((value) =>
      value.length === 0 || EMAIL_PATTERN.test(value) ? null : message
    );
    return this;
  }

  minLength(min: number, message?: string): this {
    this.rules.push((value) =>
      value.length > 0 && value.length < min
        ? message ?? `Must be at least ${min} characters`
        : null
    );
    return this;
  }

  maxLength(max: number, message?: string): this {
    this.rules.push((value) =>
      value.length > max ? message ?? `Must be at most ${max} characters` : null
    );
    return this;
  }

  pattern(regex: RegExp, message = "Invalid format"): this {
    this.rules.push((value) =>
      value.length === 0 || regex.test(value) ? null : message
    );
    return this;
  }

  url(message = "Enter a valid URL"): this {
    this.rules.push((value) => {
      if (value.length === 0) return null;
      try {
        new URL(value);
        return null;
      } catch {
        return message;
      }
    });
    return this;
  }

  matches(getOtherValue: () => string, message = "Values do not match"): this {
    this.rules.push((value) => (value !== getOtherValue() ? message : null));
    return this;
  }

  custom(rule: ValidationRule): this {
    this.rules.push(rule);
    return this;
  }

  /** Runs all rules in order, returning the first error message or null. */
  validate(value: string): string | null {
    for (const rule of this.rules) {
      const error = rule(value);
      if (error) return error;
    }
    return null;
  }
}
