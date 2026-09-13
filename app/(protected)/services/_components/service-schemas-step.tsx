"use client";

import { useEffect, useRef, useState } from "react";
import { SchemaBuilder } from "./schema-builder";
import { showToast } from "@/app/_shared/components/toast";
import { useUpdateService } from "@/lib/queries/services";

const AUTOSAVE_DELAY_MS = 500;

function useDebouncedSave(save: (schema: Record<string, unknown>) => void) {
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
  }, []);

  return (schema: Record<string, unknown>) => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    timeoutRef.current = setTimeout(() => save(schema), AUTOSAVE_DELAY_MS);
  };
}

export interface ServiceSchemasStepProps {
  serviceId: string;
  initialInputSchema: Record<string, unknown>;
  initialOutputSchema: Record<string, unknown>;
  /**
   * Fired synchronously on every valid edit, ahead of the debounced DB save
   * below — the modal keeps its own copy so a Publish click right after a
   * keystroke sends what's on screen, not whatever most recently landed in
   * the DB (which could be a moment behind while the debounce is pending).
   */
  onSchemaChange: (tab: Tab, schema: Record<string, unknown>) => void;
}

export type Tab = "input" | "output";

export function ServiceSchemasStep({
  serviceId,
  initialInputSchema,
  initialOutputSchema,
  onSchemaChange,
}: ServiceSchemasStepProps) {
  const [tab, setTab] = useState<Tab>("input");
  const updateService = useUpdateService(serviceId);

  function persist(
    patch: { inputSchema?: Record<string, unknown>; outputSchema?: Record<string, unknown> },
  ) {
    updateService.mutate(patch, {
      onError: () => showToast("error", "Could not save schema changes."),
    });
  }

  const saveInput = useDebouncedSave((schema) => persist({ inputSchema: schema }));
  const saveOutput = useDebouncedSave((schema) =>
    persist({ outputSchema: schema })
  );

  function handleInputChange(schema: Record<string, unknown>) {
    onSchemaChange("input", schema);
    saveInput(schema);
  }

  function handleOutputChange(schema: Record<string, unknown>) {
    onSchemaChange("output", schema);
    saveOutput(schema);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-1 rounded-full bg-fg/5 p-1 w-fit">
        {(["input", "output"] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`px-4 py-1.5 rounded-full text-sm font-medium transition-colors ${
              tab === t ? "bg-bg shadow-sm" : "text-fg/60 hover:text-fg"
            }`}
          >
            {t === "input" ? "Input schema" : "Output schema"}
          </button>
        ))}
      </div>

      <div className={tab === "input" ? "" : "hidden"}>
        <SchemaBuilder
          title="Input schema"
          description="What the caller sends this service."
          initialSchema={initialInputSchema}
          onChange={handleInputChange}
        />
      </div>

      <div className={tab === "output" ? "" : "hidden"}>
        <SchemaBuilder
          title="Output schema"
          description="What this service sends back."
          initialSchema={initialOutputSchema}
          onChange={handleOutputChange}
        />
      </div>
    </div>
  );
}
