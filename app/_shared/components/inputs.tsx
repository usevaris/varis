"use client";

import { Eye, EyeOff } from "lucide-react";
import { useId, useState } from "react";
import type {
  InputHTMLAttributes,
  Ref,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from "react";

export type TextFieldType =
  | "text"
  | "email"
  | "password"
  | "number"
  | "date"
  | "tel"
  | "url"
  | "search";

// Square, with the strong border the brand gives inputs. Focus turns the
// border orange in place of the global focus ring.
const FIELD_STYLES =
  "w-full border border-line-strong bg-bg px-3 py-2.5 text-sm text-fg outline-none placeholder:text-fg/40 focus:border-brand disabled:cursor-not-allowed disabled:opacity-50";

const ERROR_FIELD_STYLES = "border-danger focus:border-danger";

// --- Number constraint ---

/**
 * Restricts a text input's value to characters that form a valid number,
 * so a `type="text"` field can stand in for `type="number"` without the
 * native spinner buttons.
 *
 * Apply it automatically via `<TextField type="number" />`, or invoke
 * `sanitize`/`onChange` directly inside a caller's own onChange callback.
 *
 * @example
 * const priceConstraint = new NumberConstraint().allowDecimal().allowNegative();
 * <TextField type="number" numberConstraint={priceConstraint} ... />
 */
export class NumberConstraint {
  private decimalAllowed = false;
  private negativeAllowed = false;

  /** Allow a single decimal point. */
  allowDecimal(): this {
    this.decimalAllowed = true;
    return this;
  }

  /** Allow a leading minus sign. */
  allowNegative(): this {
    this.negativeAllowed = true;
    return this;
  }

  /** The `inputMode` a text input should use for this constraint's shape. */
  get inputMode(): "numeric" | "decimal" {
    return this.decimalAllowed ? "decimal" : "numeric";
  }

  /** Strips characters that don't belong in a number of this shape. */
  sanitize(value: string): string {
    const allowedChars = `0-9${this.decimalAllowed ? "." : ""}${
      this.negativeAllowed ? "-" : ""
    }`;
    let result = value.replace(new RegExp(`[^${allowedChars}]`, "g"), "");

    if (this.negativeAllowed) {
      const isNegative = result.startsWith("-");
      result = result.replace(/-/g, "");
      if (isNegative) result = `-${result}`;
    }

    if (this.decimalAllowed) {
      const firstDot = result.indexOf(".");
      if (firstDot !== -1) {
        result = result.slice(0, firstDot + 1) +
          result.slice(firstDot + 1).replace(/\./g, "");
      }
    }

    return result;
  }

  /** Wraps an onChange handler, sanitizing the event's value beforehand. */
  onChange<T extends { target: { value: string } }>(
    onChange?: (event: T) => void,
  ): (event: T) => void {
    return (event: T) => {
      event.target.value = this.sanitize(event.target.value);
      onChange?.(event);
    };
  }
}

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
    <label htmlFor={id} className="text-sm font-medium text-fg">
      {label}
      {required && <span className="text-danger">*</span>}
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
    <p className={`text-xs ${error ? "text-danger" : "text-fg/60"}`}>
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
  /** Only used when `type` is "number". Defaults to integers only. */
  numberConstraint?: NumberConstraint;
}

const DEFAULT_NUMBER_CONSTRAINT = new NumberConstraint();

export function TextField({
  label,
  error,
  helperText,
  wrapperClassName,
  className,
  id,
  type = "text",
  ref,
  numberConstraint,
  onChange,
  ...props
}: TextFieldProps) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const isNumber = type === "number";
  const isPassword = type === "password";
  const constraint = numberConstraint ?? DEFAULT_NUMBER_CONSTRAINT;
  const [isPasswordShown, setIsPasswordShown] = useState(false);

  const input = (
    <input
      id={fieldId}
      type={isNumber ? "text" : isPassword && isPasswordShown ? "text" : type}
      inputMode={isNumber ? constraint.inputMode : props.inputMode}
      onChange={isNumber ? constraint.onChange(onChange) : onChange}
      ref={ref}
      aria-invalid={!!error}
      // Room for the reveal button, and Edge's own reveal icon hidden so
      // only ours shows.
      className={`${FIELD_STYLES} ${
        isPassword ? "pr-10 [&::-ms-reveal]:hidden" : ""
      } ${error ? ERROR_FIELD_STYLES : ""} ${className ?? ""}`}
      {...props}
    />
  );

  return (
    <div className={`flex flex-col gap-1.5 ${wrapperClassName ?? ""}`}>
      {label && (
        <FieldLabel id={fieldId} label={label} required={props.required} />
      )}
      {isPassword ? (
        <div className="relative">
          {input}
          <button
            type="button"
            onClick={() => setIsPasswordShown((shown) => !shown)}
            disabled={props.disabled}
            aria-label={isPasswordShown ? "Hide password" : "Show password"}
            aria-controls={fieldId}
            className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-fg/50 hover:text-fg disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isPasswordShown ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        </div>
      ) : (
        input
      )}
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

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectFieldProps
  extends
    BaseFieldProps,
    Omit<SelectHTMLAttributes<HTMLSelectElement>, "children"> {
  ref?: Ref<HTMLSelectElement>;
  options: SelectOption[];
  placeholder?: string;
}

export function SelectField({
  label,
  error,
  helperText,
  wrapperClassName,
  className,
  id,
  ref,
  options,
  placeholder,
  ...props
}: SelectFieldProps) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;

  return (
    <div className={`flex flex-col gap-1.5 ${wrapperClassName ?? ""}`}>
      {label && (
        <FieldLabel id={fieldId} label={label} required={props.required} />
      )}
      <select
        id={fieldId}
        ref={ref}
        aria-invalid={!!error}
        className={`${FIELD_STYLES} appearance-none ${
          error ? ERROR_FIELD_STYLES : ""
        } ${className ?? ""}`}
        {...props}
      >
        {placeholder && (
          <option value="" disabled>
            {placeholder}
          </option>
        )}
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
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
