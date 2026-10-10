// Pure helpers translating between the click-and-select schema builder's
// field list and a JSON Schema object. No React here — schema-builder.tsx
// owns the UI, this owns the (lossy, both ways) mapping.

export type PrimitiveType = "string" | "number" | "integer" | "boolean";
export type SchemaFieldType = PrimitiveType | "array" | "object";
/** What an array's items can be: a primitive, or an object with named keys
 * (the usual shape of a data endpoint returning a list of records). */
export type ArrayItemType = PrimitiveType | "object";

export const SCHEMA_FIELD_TYPES: SchemaFieldType[] = [
  "string",
  "number",
  "integer",
  "boolean",
  "array",
  "object",
];

export const PRIMITIVE_TYPES: PrimitiveType[] = [
  "string",
  "number",
  "integer",
  "boolean",
];

export const ARRAY_ITEM_TYPES: ArrayItemType[] = [...PRIMITIVE_TYPES, "object"];

export interface SchemaField {
  key: string;
  type: SchemaFieldType;
  required: boolean;
  /** Only meaningful when type is "array" — the type of each item. */
  itemType?: ArrayItemType;
  /** Only meaningful when type is "array" and itemType is "object" — the keys
   * each item carries. Empty means an unconstrained object. */
  itemFields?: SchemaField[];
  /** The schema's `description`, which agents read. `varis build` writes it
   * from code comments; the builder carries it through unchanged. */
  description?: string;
}

/** Seeded on draft creation, before the user has defined any fields. */
export const EMPTY_OBJECT_SCHEMA = {
  type: "object" as const,
  properties: {},
  required: [] as string[],
};

/**
 * Output fields are a declarative promise the service must fulfill, not an
 * expectation of what a caller happens to send — so "required" isn't a
 * meaningful per-field choice there, every declared output key is always
 * required. Used to normalize output fields wherever they're constructed.
 */
export function withAllRequired(fields: SchemaField[]): SchemaField[] {
  return fields.map((field) => {
    const itemFields = field.itemFields
      ? withAllRequired(field.itemFields)
      : undefined;
    if (field.required && itemFields === field.itemFields) return field;
    return {
      ...field,
      required: true,
      ...(itemFields && { itemFields }),
    };
  });
}

function propertySchemaFor(field: SchemaField): Record<string, unknown> {
  const schema = shapeSchemaFor(field);
  // First, matching where varis build puts it.
  return field.description ? { description: field.description, ...schema } : schema;
}

function shapeSchemaFor(field: SchemaField): Record<string, unknown> {
  if (field.type === "array") {
    if (field.itemType === "object") {
      return {
        type: "array",
        items: fieldsToJsonSchema(field.itemFields ?? []),
      };
    }
    return { type: "array", items: { type: field.itemType ?? "string" } };
  }
  if (field.type === "object") {
    return { type: "object", properties: {}, required: [] };
  }
  return { type: field.type };
}

export function fieldsToJsonSchema(
  fields: SchemaField[],
): Record<string, unknown> {
  const properties: Record<string, unknown> = {};
  const required: string[] = [];

  for (const field of fields) {
    if (!field.key.trim()) continue;
    properties[field.key] = propertySchemaFor(field);
    if (field.required) required.push(field.key);
  }

  return { type: "object", properties, required };
}

/** Recognizes exactly the shapes propertySchemaFor can produce. */
function fieldFromPropertySchema(
  key: string,
  value: unknown,
  required: boolean,
): SchemaField | null {
  if (typeof value !== "object" || value === null) return null;
  // A string description is carried on the field; the shape checks below see
  // the schema without it.
  const { description, ...schema } = value as Record<string, unknown>;
  if (description !== undefined && typeof description !== "string") return null;
  const field = shapeFieldFrom(key, schema, required);
  return field && description ? { ...field, description } : field;
}

function shapeFieldFrom(
  key: string,
  schema: Record<string, unknown>,
  required: boolean,
): SchemaField | null {
  const type = schema.type;

  if (type === "string" || type === "number" || type === "integer" || type === "boolean") {
    if (Object.keys(schema).length !== 1) return null;
    return { key, type, required };
  }

  if (type === "array") {
    const items = schema.items;
    if (
      Object.keys(schema).length !== 2 ||
      typeof items !== "object" ||
      items === null
    ) {
      return null;
    }
    const itemType = (items as Record<string, unknown>).type;

    if (itemType === "object") {
      const { fields: itemFields, lossy } = jsonSchemaToFields(items);
      if (lossy) return null;
      return { key, type: "array", required, itemType: "object", itemFields };
    }

    if (
      Object.keys(items).length !== 1 ||
      (itemType !== "string" && itemType !== "number" &&
        itemType !== "integer" && itemType !== "boolean")
    ) {
      return null;
    }
    return { key, type: "array", required, itemType };
  }

  if (type === "object") {
    const properties = schema.properties;
    const nestedRequired = schema.required;
    const propsEmpty = typeof properties === "object" && properties !== null &&
      Object.keys(properties).length === 0;
    const reqEmpty = nestedRequired === undefined ||
      (Array.isArray(nestedRequired) && nestedRequired.length === 0);
    if (Object.keys(schema).length > 3 || !propsEmpty || !reqEmpty) return null;
    return { key, type: "object", required };
  }

  return null;
}

/**
 * Best-effort reverse of fieldsToJsonSchema. `lossy: true` means the schema
 * uses shapes the builder can't render (nested properties, unions, enums,
 * etc.) — the caller should fall back to code-only editing rather than
 * silently dropping information on the next builder edit.
 */
export function jsonSchemaToFields(
  schema: unknown,
): { fields: SchemaField[]; lossy: boolean } {
  if (typeof schema !== "object" || schema === null) {
    return { fields: [], lossy: true };
  }

  const root = schema as Record<string, unknown>;
  if (root.type !== "object") return { fields: [], lossy: true };

  const properties = root.properties;
  if (typeof properties !== "object" || properties === null) {
    return { fields: [], lossy: Object.keys(root).some((k) => k !== "type") };
  }

  const requiredList = Array.isArray(root.required) ? root.required : [];
  const requiredSet = new Set(
    requiredList.filter((v): v is string => typeof v === "string"),
  );

  // A root description is kept by schemaStateToJson in draft-payload.ts.
  const knownRootKeys = new Set(["type", "properties", "required", "description"]);
  let lossy = Object.keys(root).some((k) => !knownRootKeys.has(k));

  const fields: SchemaField[] = [];
  for (const [key, value] of Object.entries(properties)) {
    const field = fieldFromPropertySchema(key, value, requiredSet.has(key));
    if (!field) {
      lossy = true;
      continue;
    }
    fields.push(field);
  }

  return { fields, lossy };
}

/** Mirrors the root-type check the publish_service RPC and server action enforce. */
export function isValidJsonSchemaObject(
  value: unknown,
): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const rootType = (value as Record<string, unknown>).type;
  return rootType === "object" || rootType === "array";
}
