// Chainable validation rules for one field's string value. A plain module,
// not a client one, so a route handler and the form it serves check input
// with the same rules.

export type ValidationRule = (value: string) => string | null;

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
