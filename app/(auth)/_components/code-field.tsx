"use client";

import { useEffect, useRef } from "react";
import type { ClipboardEvent, KeyboardEvent } from "react";
import { codeDigits, EMAIL_CODE_LENGTH, isCompleteCode } from "@/lib/auth/email-code";

export interface CodeFieldProps {
  /** The digits entered so far, left to right, with no gaps. */
  value: string;
  onChange: (value: string) => void;
  /** Called once the last digit is in, with the whole code. */
  onComplete?: (code: string) => void;
  disabled?: boolean;
  invalid?: boolean;
  label: string;
}

/**
 * One box per digit of the emailed code. Typing moves to the next box and
 * Backspace to the previous one. A pasted code, or one the phone's keyboard
 * offers from the email (autoComplete="one-time-code"), fills every box at
 * once, from wherever it lands.
 */
export function CodeField(
  { value, onChange, onComplete, disabled, invalid, label }: CodeFieldProps,
) {
  const boxes = useRef<(HTMLInputElement | null)[]>([]);
  const focusBox = (index: number) =>
    boxes.current[Math.min(Math.max(index, 0), EMAIL_CODE_LENGTH - 1)]?.focus();

  // Start in the first box, and go back there when the code is cleared,
  // as it is after a wrong code.
  useEffect(() => {
    if (value === "") focusBox(0);
  }, [value]);

  /** Writes `digits` from box `index` on, then moves past them. */
  function fill(index: number, digits: string) {
    if (digits === "") return;
    const start = Math.min(index, value.length);
    const next = codeDigits(value.slice(0, start) + digits + value.slice(start + digits.length));
    onChange(next);
    focusBox(start + digits.length);
    if (isCompleteCode(next)) onComplete?.(next);
  }

  function handleChange(index: number, typed: string) {
    const digits = codeDigits(typed);
    const current = value[index];
    // Typing into a filled box: the box now holds two characters, the old
    // digit and the new one. Keep the new one.
    if (digits.length === 2 && current !== undefined) {
      fill(index, typed.startsWith(current) ? digits[1]! : digits[0]!);
      return;
    }
    fill(index, digits);
  }

  function handleKeyDown(index: number, event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Backspace") {
      event.preventDefault();
      // An empty box deletes the digit before it, the way a single field would.
      const target = value[index] === undefined ? index - 1 : index;
      if (target < 0) return;
      onChange(value.slice(0, target) + value.slice(target + 1));
      focusBox(target);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      focusBox(index - 1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      focusBox(index + 1);
    }
  }

  function handlePaste(index: number, event: ClipboardEvent<HTMLInputElement>) {
    event.preventDefault();
    fill(index, codeDigits(event.clipboardData.getData("text")));
  }

  return (
    <div role="group" aria-label={label} className="flex justify-center gap-2">
      {Array.from({ length: EMAIL_CODE_LENGTH }, (_, index) => (
        <input
          key={index}
          ref={(element) => {
            boxes.current[index] = element;
          }}
          aria-label={`Digit ${index + 1} of ${EMAIL_CODE_LENGTH}`}
          value={value[index] ?? ""}
          onChange={(event) => handleChange(index, event.target.value)}
          onKeyDown={(event) => handleKeyDown(index, event)}
          onPaste={(event) => handlePaste(index, event)}
          onFocus={(event) => event.target.select()}
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete={index === 0 ? "one-time-code" : "off"}
          disabled={disabled}
          aria-invalid={invalid}
          className={`h-12 w-11 rounded-xl border bg-transparent text-center text-lg font-medium text-fg outline-none focus:ring-1 focus:ring-blue-500/50 disabled:cursor-not-allowed disabled:opacity-50 ${
            invalid ? "border-red-500" : "border-fg/8"
          }`}
        />
      ))}
    </div>
  );
}
