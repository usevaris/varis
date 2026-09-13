"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { CodeEditor } from "@/app/_shared/components/code-editor";
import { TextField } from "@/app/_shared/components/inputs";
import { SelectField } from "@/app/_shared/components/inputs";
import {
  fieldsToJsonSchema,
  isValidJsonSchemaObject,
  jsonSchemaToFields,
  PRIMITIVE_TYPES,
  SCHEMA_FIELD_TYPES,
  type SchemaField,
  type SchemaFieldType,
} from "@/lib/schema/json-schema";

const TYPE_OPTIONS = SCHEMA_FIELD_TYPES.map((type) => ({
  value: type,
  label: type,
}));

const ITEM_TYPE_OPTIONS = PRIMITIVE_TYPES.map((type) => ({
  value: type,
  label: type,
}));

export interface SchemaBuilderProps {
  title: string;
  description?: string;
  /** Read once, on mount — after that this component owns its own state and
   * reports changes upward via onChange. See the comment above the state
   * declarations for why. */
  initialSchema: Record<string, unknown>;
  onChange: (schema: Record<string, unknown>) => void;
}

/**
 * Split-pane editor for one JSON Schema: a click-and-select field list on the
 * left, a live JSON code view on the right. Deliberately uncontrolled after
 * mount rather than syncing from a `schema` prop on every change — the parent
 * only ever needs to *read* changes (to autosave them), never push a new
 * schema back down mid-session, so treating this as "seeded once, then
 * self-owned" avoids a feedback loop where our own edits would bounce back
 * in as a prop update and fight the user's cursor in the code pane.
 */
export function SchemaBuilder({
  title,
  description,
  initialSchema,
  onChange,
}: SchemaBuilderProps) {
  const [{ fields, lossy }, setFieldState] = useState(() =>
    jsonSchemaToFields(initialSchema)
  );
  const [codeText, setCodeText] = useState(() =>
    JSON.stringify(initialSchema, null, 2)
  );
  const [codeError, setCodeError] = useState<string | null>(null);

  const [newKey, setNewKey] = useState("");
  const [newType, setNewType] = useState<SchemaFieldType>("string");
  const [newItemType, setNewItemType] = useState<typeof PRIMITIVE_TYPES[number]>(
    "string",
  );
  const [newRequired, setNewRequired] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  function applyFields(next: SchemaField[]) {
    setFieldState({ fields: next, lossy: false });
    const schema = fieldsToJsonSchema(next);
    setCodeText(JSON.stringify(schema, null, 2));
    setCodeError(null);
    onChange(schema);
  }

  function addField() {
    const key = newKey.trim();
    if (!key) {
      setAddError("Give the field a key.");
      return;
    }
    if (fields.some((f) => f.key === key)) {
      setAddError("That key is already used.");
      return;
    }

    applyFields([
      ...fields,
      {
        key,
        type: newType,
        required: newRequired,
        ...(newType === "array" && { itemType: newItemType }),
      },
    ]);

    setNewKey("");
    setNewType("string");
    setNewItemType("string");
    setNewRequired(false);
    setAddError(null);
  }

  function removeField(key: string) {
    applyFields(fields.filter((f) => f.key !== key));
  }

  function toggleRequired(key: string) {
    applyFields(
      fields.map((f) => (f.key === key ? { ...f, required: !f.required } : f)),
    );
  }

  function handleCodeChange(text: string) {
    setCodeText(text);

    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      setCodeError("Invalid JSON.");
      return;
    }

    if (!isValidJsonSchemaObject(parsed)) {
      setCodeError('Needs a root "type" of "object" or "array".');
      return;
    }

    setCodeError(null);
    setFieldState(jsonSchemaToFields(parsed));
    onChange(parsed);
  }

  return (
    <div className="flex flex-col gap-2">
      <div>
        <h3 className="text-sm font-semibold">{title}</h3>
        {description && (
          <p className="text-xs text-fg/60 mt-0.5">{description}</p>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="flex flex-col gap-3">
          {lossy ? (
            <p className="text-xs text-fg/60 rounded-xl border border-fg/8 p-3">
              This schema uses structure the builder can&apos;t display (nested
              objects, unions, etc). Edit it as code on the right — your
              changes there are still saved.
            </p>
          ) : (
            <>
              {fields.length === 0 && (
                <p className="text-xs text-fg/50">No fields yet.</p>
              )}
              <div className="flex flex-col gap-1.5 max-h-52 overflow-y-auto">
                {fields.map((field) => (
                  <div
                    key={field.key}
                    className="flex items-center gap-2 text-sm rounded-lg border border-fg/8 px-3 py-2"
                  >
                    <code className="flex-1 truncate">{field.key}</code>
                    <span className="text-xs text-fg/50 shrink-0">
                      {field.type === "array"
                        ? `array<${field.itemType}>`
                        : field.type}
                    </span>
                    <label className="flex items-center gap-1 text-xs text-fg/60 shrink-0">
                      <input
                        type="checkbox"
                        checked={field.required}
                        onChange={() => toggleRequired(field.key)}
                      />
                      required
                    </label>
                    <button
                      type="button"
                      onClick={() => removeField(field.key)}
                      className="shrink-0 rounded p-1 hover:bg-fg/10"
                      aria-label={`Remove ${field.key}`}
                    >
                      <Trash2 size={14} className="text-fg/50" />
                    </button>
                  </div>
                ))}
              </div>

              <div className="flex flex-col gap-2 rounded-xl border border-fg/8 p-3">
                <div className="flex gap-2">
                  <TextField
                    placeholder="field_key"
                    value={newKey}
                    onChange={(e) => setNewKey(e.target.value)}
                    wrapperClassName="flex-1"
                    className="!rounded-lg !py-1.5"
                  />
                  <SelectField
                    options={TYPE_OPTIONS}
                    value={newType}
                    onChange={(e) =>
                      setNewType(e.target.value as SchemaFieldType)}
                    wrapperClassName="w-28"
                    className="!rounded-lg !py-1.5"
                  />
                </div>
                {newType === "array" && (
                  <SelectField
                    label="Item type"
                    options={ITEM_TYPE_OPTIONS}
                    value={newItemType}
                    onChange={(e) =>
                      setNewItemType(
                        e.target.value as typeof PRIMITIVE_TYPES[number],
                      )}
                    className="!rounded-lg !py-1.5"
                  />
                )}
                <div className="flex items-center justify-between">
                  <label className="flex items-center gap-1.5 text-xs text-fg/70">
                    <input
                      type="checkbox"
                      checked={newRequired}
                      onChange={(e) => setNewRequired(e.target.checked)}
                    />
                    Required
                  </label>
                  <button
                    type="button"
                    onClick={addField}
                    className="text-xs font-medium rounded-full px-3 py-1.5 bg-fg/5 hover:bg-fg/10"
                  >
                    Add field
                  </button>
                </div>
                {addError && (
                  <p className="text-xs text-red-500">{addError}</p>
                )}
              </div>
            </>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <CodeEditor value={codeText} onChange={handleCodeChange} minHeight="260px" />
          {codeError && <p className="text-xs text-red-500">{codeError}</p>}
        </div>
      </div>
    </div>
  );
}
