"use client";

import { useState } from "react";
import { SchemaBuilder } from "./schema-builder";
import type { SchemaField } from "@/lib/schema/json-schema";

export type Tab = "input" | "output";

export interface ServiceSchemasStepProps {
  inputFields: SchemaField[];
  inputLossy: boolean;
  onInputChange: (fields: SchemaField[]) => void;
  /** Shown under the input builder, e.g. a nested field on a GET service. */
  inputError?: string;
  outputFields: SchemaField[];
  outputLossy: boolean;
  onOutputChange: (fields: SchemaField[]) => void;
}

/** Tab switcher over the two schema builders. Purely presentational — the
 * modal owns all the state, this just lays it out. */
export function ServiceSchemasStep({
  inputFields,
  inputLossy,
  onInputChange,
  inputError,
  outputFields,
  outputLossy,
  onOutputChange,
}: ServiceSchemasStepProps) {
  const [tab, setTab] = useState<Tab>("input");

  return (
    <div className="flex flex-col gap-10">
      <div className="flex flex-col gap-3">
        <SchemaBuilder
          title="Input schema"
          description="The fields your endpoint receives: query parameters for GET, the JSON body for POST"
          fields={inputFields}
          lossy={inputLossy}
          onChange={onInputChange}
        />
        {inputError && (
          <p role="alert" className="px-3 text-xs text-red-500">
            {inputError}
          </p>
        )}
      </div>

      <SchemaBuilder
        title="Output schema"
        description="Structure of the promise returned. Transactions depend on output validity."
        fields={outputFields}
        lossy={outputLossy}
        onChange={onOutputChange}
        requiredEditable={false}
      />
    </div>
  );
}
