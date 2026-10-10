"use client";

import { useState } from "react";
import { CodeEditor } from "@/app/_shared/components/code-editor";
import {
  SegmentedControl,
  type SegmentedControlOption,
} from "@/app/_shared/components/segmented-control";
import { jsonSchemaToFields, type SchemaField } from "@/lib/schema/json-schema";
import type { ServiceDetail } from "@/lib/queries/services";
import { Code, LayoutTemplate } from "lucide-react";

type ContractView = "visual" | "code";

const VIEW_OPTIONS: SegmentedControlOption<ContractView>[] = [
  {
    value: "visual",
    label: "Visual",
    icon: <LayoutTemplate size={13} className="shrink-0" />,
  },
  {
    value: "code",
    label: "Code",
    icon: <Code size={13} className="shrink-0" />,
  },
];

export function ServiceContract({ service }: { service: ServiceDetail }) {
  const [view, setView] = useState<ContractView>("visual");

  const input = jsonSchemaToFields(service.input_schema);
  const output = jsonSchemaToFields(service.output_schema);

  const codeText = JSON.stringify(
    {
      name: service.name,
      slug: service.slug,
      description: service.description,
      ...(service.instructions && { instructions: service.instructions }),
      service_type: service.service_type,
      endpoint_url: service.endpoint_url,
      price_credits: service.price_credits,
      version: service.version,
      categories: service.service_category_assignments
        .map((a) => a.category_slug)
        .sort(),
      input_schema: service.input_schema,
      output_schema: service.output_schema,
    },
    null,
    2,
  );

  return (
    <div className="flex flex-col gap-3 py-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-fg">Contract</h2>
        <SegmentedControl
          size="md"
          options={VIEW_OPTIONS}
          value={view}
          onChange={setView}
        />
      </div>

      {view === "visual"
        ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {service.instructions && (
              <div className="flex flex-col gap-2 rounded-3xl border border-fg/8 px-6 py-5 md:col-span-2">
                <h3 className="text-xs font-medium uppercase tracking-wide text-fg/60">
                  Instructions for agents
                </h3>
                <p className="whitespace-pre-line text-sm text-fg/90">
                  {service.instructions}
                </p>
              </div>
            )}
            <SchemaFieldList
              title="Input"
              fields={input.fields}
              lossy={input.lossy}
            />
            <SchemaFieldList
              title="Output"
              fields={output.fields}
              lossy={output.lossy}
            />
          </div>
        )
        : (
          <div className="h-96 rounded-2xl border border-fg/8 bg-fg/2 p-1">
            <CodeEditor
              value={codeText}
              onChange={() => {}}
              readOnly
              height="100%"
              className="h-full"
            />
          </div>
        )}
    </div>
  );
}

function SchemaFieldList({
  title,
  fields,
  lossy,
}: {
  title: string;
  fields: SchemaField[];
  lossy: boolean;
}) {
  return (
    <div className="flex flex-col gap-2 rounded-3xl border border-fg/8 px-6 py-5">
      <h3 className="text-xs font-medium uppercase tracking-wide text-fg/60">
        {title}
      </h3>

      {lossy
        ? (
          <p className="text-xs text-fg/60">
            This schema uses structure the visual view can&apos;t display, see
            the Code view instead.
          </p>
        )
        : fields.length === 0
        ? <p className="text-xs text-fg/50">No fields.</p>
        : (
          <div className="flex flex-col divide-y divide-fg/5">
            {fields.map((field) => (
              <div key={field.key} className="flex flex-col gap-1 py-2">
                <div className="flex items-center justify-between gap-3 text-sm">
                  <p className="flex-1">
                    <span className="truncate text-fg/90">
                      {field.key}
                    </span>
                    {!field.required && (
                      <span className="rounded-full ml-2 bg-fg/8 px-1.5 py-0.5 text-[10px] text-fg/60">
                        optional
                      </span>
                    )}
                  </p>
                  <span className="flex shrink-0 items-center gap-2">
                    <span className="text-xs italic text-fg/50">
                      {field.type === "array"
                        ? `array<${field.itemType}>`
                        : field.type}
                    </span>
                  </span>
                </div>

                {field.description && (
                  <p className="whitespace-pre-line text-xs text-fg/60">
                    {field.description}
                  </p>
                )}

                {field.type === "array" && field.itemType === "object" &&
                  (field.itemFields?.length
                    ? (
                      <div className="flex flex-wrap gap-1.5 pl-3">
                        {field.itemFields.map((item) => (
                          <span
                            key={item.key}
                            className="flex items-center gap-1.5 rounded-full border border-fg/8 px-2 py-0.5 text-[11px] text-fg/70"
                          >
                            {item.key}
                            <span className="italic text-fg/45">
                              {item.type === "array"
                                ? `array<${item.itemType}>`
                                : item.type}
                            </span>
                          </span>
                        ))}
                      </div>
                    )
                    : (
                      <p className="pl-3 text-[11px] text-fg/45">
                        Unconstrained item keys.
                      </p>
                    ))}
              </div>
            ))}
          </div>
        )}
    </div>
  );
}
