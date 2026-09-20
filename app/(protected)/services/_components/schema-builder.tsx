"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { SelectField, TextField } from "@/app/_shared/components/inputs";
import {
  SegmentedControl,
  type SegmentedControlOption,
} from "@/app/_shared/components/segmented-control";
import {
  ARRAY_ITEM_TYPES,
  type ArrayItemType,
  SCHEMA_FIELD_TYPES,
  type SchemaField,
  type SchemaFieldType,
} from "@/lib/schema/json-schema";

const TYPE_OPTIONS = SCHEMA_FIELD_TYPES.map((type) => ({
  value: type,
  label: type,
}));

const ITEM_TYPE_OPTIONS = ARRAY_ITEM_TYPES.map((type) => ({
  value: type,
  label: type === "object" ? "object (list of records)" : type,
}));

/** JSON keys with whitespace are legal but a trap — callers can't reach them
 * with dot access and most SDK-generated clients mangle them. The builder
 * refuses them outright rather than silently rewriting what was typed. */
const KEY_HAS_WHITESPACE = /\s/;
const KEY_WHITESPACE_ERROR = "Keys can't contain spaces.";

type Requiredness = "optional" | "required";

const REQUIRED_OPTIONS: SegmentedControlOption<Requiredness>[] = [
  { value: "optional", label: "Optional" },
  { value: "required", label: "Required" },
];

export interface SchemaBuilderProps {
  title: string;
  description?: string;
  fields: SchemaField[];
  /** True when the schema currently holds structure (nested objects, unions,
   * etc) this field list can't represent — the fields prop is then stale and
   * the caller should keep editing via the code pane instead. */
  lossy: boolean;
  onChange: (fields: SchemaField[]) => void;
  /** False for output schemas: every declared output key is an unconditional
   * promise, so there's nothing to toggle — new fields are added as required
   * and the per-field checkbox is hidden. */
  requiredEditable?: boolean;
}

/**
 * Click-and-select field list for one JSON Schema (input or output). Fully
 * controlled — the parent modal owns the field list (and the raw schema when
 * it's too complex to represent here) so it can keep the single whole-payload
 * code view in sync from one source of truth.
 */
export function SchemaBuilder({
  title,
  description,
  fields,
  lossy,
  onChange,
  requiredEditable = true,
}: SchemaBuilderProps) {
  const [newKey, setNewKey] = useState("");
  const [newType, setNewType] = useState<SchemaFieldType>("string");
  const [newItemType, setNewItemType] = useState<ArrayItemType>("string");
  const [newRequired, setNewRequired] = useState<Requiredness>("required");
  const [addError, setAddError] = useState<string | null>(null);

  const keyInvalid = KEY_HAS_WHITESPACE.test(newKey);

  function addField() {
    const key = newKey.trim();
    if (!key) {
      setAddError("Give the field a key.");
      return;
    }
    if (KEY_HAS_WHITESPACE.test(key)) {
      setAddError(KEY_WHITESPACE_ERROR);
      return;
    }
    if (fields.some((f) => f.key === key)) {
      setAddError("That key is already used.");
      return;
    }

    onChange([
      ...fields,
      {
        key,
        type: newType,
        required: requiredEditable ? newRequired === "required" : true,
        ...(newType === "array" && { itemType: newItemType }),
      },
    ]);

    setNewKey("");
    setNewType("string");
    setNewItemType("string");
    setNewRequired("required");
    setAddError(null);
  }

  function removeField(key: string) {
    onChange(fields.filter((f) => f.key !== key));
  }

  function setFieldRequired(key: string, required: boolean) {
    onChange(fields.map((f) => (f.key === key ? { ...f, required } : f)));
  }

  return (
    <div className="flex flex-col gap-3">
      <div>
        <h3 className="text-sm font-semibold">{title}</h3>
        {description && (
          <p className="text-xs text-fg/60 mt-0.5">{description}</p>
        )}
      </div>

      {lossy
        ? (
          <p className="text-xs text-fg/60 rounded-xl border border-fg/8 p-3">
            This schema uses structure the builder can&apos;t display (nested
            objects, unions, etc). Edit it in the code panel on the right — your
            changes there are still saved.
          </p>
        )
        : (
          <>
            {fields.length === 0 && (
              <p className="text-xs text-fg/50">No fields yet.</p>
            )}
            <div className="flex flex-col gap-1.5">
              {fields.map((field) => (
                <div
                  key={field.key}
                  className="flex items-center gap-2 text-sm rounded-full border border-fg/8 px-3 py-2"
                >
                  <p className="flex-1 ml-2 truncate">
                    {field.key}{" "}
                    <span className="text-xs ml-2 italic text-fg/50 shrink-0">
                      {field.type === "array"
                        ? `array<${field.itemType}>`
                        : field.type}
                    </span>
                  </p>

                  {requiredEditable && (
                    <SegmentedControl
                      size="sm"
                      options={REQUIRED_OPTIONS}
                      value={field.required ? "required" : "optional"}
                      onChange={(v) =>
                        setFieldRequired(field.key, v === "required")}
                    />
                  )}
                  <button
                    type="button"
                    title="Remove"
                    onClick={() => removeField(field.key)}
                    className="shrink-0 rounded-full cursor-pointer p-1 text-fg/50 hover:text-red-500/60"
                    aria-label={`Remove ${field.key}`}
                  >
                    <Trash2 size={16} className="" />
                  </button>
                </div>
              ))}
            </div>

            <div className="flex flex-col gap-2 rounded-3xl bg-fg/2 border border-fg/8 p-3 pt-4">
              <div className="flex items-start gap-2">
                <TextField
                  placeholder="field_key"
                  value={newKey}
                  onChange={(e) => {
                    setNewKey(e.target.value);
                    setAddError(null);
                  }}
                  wrapperClassName="flex-1"
                  className="!px-3 !py-1.5"
                  error={keyInvalid ? KEY_WHITESPACE_ERROR : addError ??
                    undefined}
                />
                <SelectField
                  options={TYPE_OPTIONS}
                  value={newType}
                  onChange={(e) =>
                    setNewType(e.target.value as SchemaFieldType)}
                  wrapperClassName="w-28"
                  className="!px-3 !py-1.5"
                />
              </div>
              {newType === "array" && (
                <SelectField
                  label="Nested item type"
                  options={ITEM_TYPE_OPTIONS}
                  value={newItemType}
                  onChange={(e) =>
                    setNewItemType(e.target.value as ArrayItemType)}
                  className="!px-3 !py-1.5"
                />
              )}
              <div className="flex mt-3 items-center justify-between">
                {requiredEditable
                  ? (
                    <SegmentedControl
                      size="sm"
                      options={REQUIRED_OPTIONS}
                      value={newRequired}
                      onChange={setNewRequired}
                    />
                  )
                  : <span />}
                <button
                  type="button"
                  onClick={addField}
                  className="text-xs font-medium rounded-full px-3 py-1.5 bg-fg/5 hover:bg-fg/10"
                >
                  Add field
                </button>
              </div>
            </div>
          </>
        )}
    </div>
  );
}
