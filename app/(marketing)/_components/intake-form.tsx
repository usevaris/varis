"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { SelectField, TextField } from "@/app/_shared/components/inputs";
import {
  submitSkillIntakeForm,
  type SkillIntakeFormValues,
} from "@/lib/skill-intake/submit-form";
import { CHARGE_INTENTS, type SkillIntakeField } from "@/lib/skill-intake/validate";

const CHARGE_LABELS: Record<(typeof CHARGE_INTENTS)[number], string> = {
  yes: "Yes",
  maybe: "Maybe",
  no: "No",
};

const CHARGE_OPTIONS = CHARGE_INTENTS.map((intent) => ({
  value: intent,
  label: CHARGE_LABELS[intent],
}));

const EMPTY: SkillIntakeFormValues = {
  name: "",
  email: "",
  charge_intent: "",
  github_url: "",
  website: "",
};

type Status = "idle" | "sending" | "done";

/**
 * The homepage's intake form. Submits through lib/skill-intake/submit-form.ts
 * to POST /api/skill-intakes, and replaces itself with a confirmation on
 * success. UTM tags travel in the varis_utm cookie, so the form never
 * handles them. Unframed: the section's card (BleedCard) frames it.
 */
export function IntakeForm() {
  const [values, setValues] = useState<SkillIntakeFormValues>(EMPTY);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<SkillIntakeField, string>>>({});
  const [formError, setFormError] = useState<string>();
  const [status, setStatus] = useState<Status>("idle");
  const [submitted, setSubmitted] = useState<{ name: string; email: string }>();

  function update(field: keyof SkillIntakeFormValues, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
    if (field in fieldErrors) {
      setFieldErrors((current) => ({ ...current, [field]: undefined }));
    }
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (status === "sending") return;
    setStatus("sending");
    setFormError(undefined);

    const result = await submitSkillIntakeForm(values);
    if (result.ok) {
      setSubmitted({ name: values.name.trim(), email: values.email.trim().toLowerCase() });
      setStatus("done");
      return;
    }
    setFieldErrors(result.fieldErrors);
    setFormError(result.formError);
    setStatus("idle");
  }

  if (status === "done" && submitted) {
    return <IntakeConfirmation name={submitted.name} email={submitted.email} />;
  }

  return (
    <form
      noValidate
      onSubmit={onSubmit}
      className="relative"
    >
      {/* One field per line, in the order people answer them. */}
      <div className="grid gap-5">
        <TextField
          label="Name"
          name="name"
          autoComplete="name"
          value={values.name}
          onChange={(event) => update("name", event.target.value)}
          error={fieldErrors.name}
          maxLength={100}
        />
        <TextField
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          value={values.email}
          onChange={(event) => update("email", event.target.value)}
          error={fieldErrors.email}
        />
        <SelectField
          label="Would you charge for your skills?"
          name="charge_intent"
          placeholder="Choose an answer"
          options={CHARGE_OPTIONS}
          value={values.charge_intent}
          onChange={(event) => update("charge_intent", event.target.value)}
          error={fieldErrors.charge_intent}
          // Dimmed like a text field's placeholder until an answer is picked.
          className={values.charge_intent ? "" : "text-fg/40"}
        />
        {/* A profile, not a repository: a creator with skills in several
            repositories doesn't have to pick one. A bare handle works too
            (lib/skill-intake/validate.ts). */}
        <TextField
          label="GitHub profile"
          name="github_url"
          inputMode="url"
          autoComplete="url"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="https://github.com/you"
          value={values.github_url}
          onChange={(event) => update("github_url", event.target.value)}
          error={fieldErrors.github_url}
        />
      </div>

      <Honeypot value={values.website} onChange={(value) => update("website", value)} />

      {formError && (
        <p role="alert" className="mt-5 text-[14px] text-danger">
          {formError}
        </p>
      )}

      {/* At the form's right end, where the eye finishes the last field. */}
      <div className="mt-7 flex justify-end">
        <button
          type="submit"
          disabled={status === "sending"}
          className="press inline-flex h-11 cursor-pointer items-center bg-brand px-5 text-[15px] text-on-brand hover:bg-brand-hover disabled:cursor-progress disabled:opacity-70"
        >
          {status === "sending" ? "Sending" : "Join as a creator"}
        </button>
      </div>
    </form>
  );
}

/**
 * A field people never see or reach, which a form-filling bot fills. The
 * route answers a filled one with a success that records nothing. Off
 * screen rather than display:none, which some bots skip.
 */
function Honeypot({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <div aria-hidden className="absolute -left-[10000px] size-px overflow-hidden">
      <label>
        Leave this field empty
        <input
          type="text"
          name="website"
          tabIndex={-1}
          autoComplete="off"
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      </label>
    </div>
  );
}

function IntakeConfirmation({ name, email }: { name: string; email: string }) {
  const headingRef = useRef<HTMLHeadingElement>(null);

  // Move focus to the confirmation, so a screen reader announces it and a
  // keyboard user isn't left on a button that no longer exists.
  useEffect(() => headingRef.current?.focus(), []);

  return (
    <div role="status">
      <span aria-hidden className="block h-0.5 w-10 bg-brand" />
      <h3 ref={headingRef} tabIndex={-1} className="site-heading mt-6 outline-none">
        You&rsquo;re on the list, {name}.
      </h3>
      <p className="site-body mt-4">
        We&rsquo;ll email {email} about publishing your skills. To change your answers, send the
        form again with the same email.
      </p>
    </div>
  );
}
