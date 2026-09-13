"use client";

import { useEffect, useState } from "react";
import { Check, Loader2, TriangleAlert, X } from "lucide-react";
import { Modal } from "@/app/_shared/components/modal";
import { Button } from "@/app/_shared/components/button";
import { SelectField, TextField } from "@/app/_shared/components/inputs";
import { showToast } from "@/app/_shared/components/toast";
import { workspaceQuery } from "@/lib/queries/identity";
import { serviceCategoriesQuery } from "@/lib/queries/agent";
import { SERVICE_TYPES, type ServiceType } from "../types";
import {
  useCheckSlugAvailable,
  useCreateDraftService,
  useDeleteDraftService,
  useUpdateService,
  useUpdateServiceCategories,
  usePublishDraftService,
} from "@/lib/queries/services";
import { EMPTY_OBJECT_SCHEMA } from "@/lib/schema/json-schema";
import { ServiceSchemasStep, type Tab } from "./service-schemas-step";

type Stage = "details" | "schemas";

const TYPE_OPTIONS = SERVICE_TYPES.map((type) => ({ value: type, label: type }));

function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

function isHttpsUrl(value: string): boolean {
  if (!value.startsWith("https://")) return false;
  try {
    new URL(value);
    return true;
  } catch {
    return false;
  }
}

const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/;
const PRICE_PATTERN = /^\d+(\.\d)?$/;

function initialState() {
  return {
    stage: "details" as Stage,
    serviceId: null as string | null,
    name: "",
    slug: "",
    slugTouched: false,
    serviceType: "" as ServiceType | "",
    endpointUrl: "",
    priceCentsText: "0",
    categorySlugs: new Set<string>(),
    inputSchema: EMPTY_OBJECT_SCHEMA as Record<string, unknown>,
    outputSchema: EMPTY_OBJECT_SCHEMA as Record<string, unknown>,
    confirmDelete: false,
  };
}

export function CreateServiceModal({ isEmpty }: { isEmpty: boolean }) {
  const { data: workspace } = workspaceQuery();
  const { data: categories } = serviceCategoriesQuery();

  const [open, setOpen] = useState(false);
  const [state, setState] = useState(initialState);
  const {
    stage,
    serviceId,
    name,
    slug,
    serviceType,
    endpointUrl,
    priceCentsText,
    categorySlugs,
    inputSchema,
    outputSchema,
    confirmDelete,
  } = state;

  const [debouncedSlug, setDebouncedSlug] = useState(slug);
  useEffect(() => {
    const timeout = setTimeout(() => setDebouncedSlug(slug), 300);
    return () => clearTimeout(timeout);
  }, [slug]);

  const slugFormatValid = SLUG_PATTERN.test(slug);
  const { data: slugAvailable, isFetching: checkingSlug } = useCheckSlugAvailable(
    workspace?.id,
    debouncedSlug,
    serviceId,
  );

  const createDraft = useCreateDraftService();
  const updateService = useUpdateService(serviceId);
  const updateCategories = useUpdateServiceCategories(serviceId);
  const deleteDraft = useDeleteDraftService();
  const publish = usePublishDraftService();

  const priceValid = PRICE_PATTERN.test(priceCentsText.trim());
  const priceCredits = priceValid
    ? Math.round(parseFloat(priceCentsText) * 100)
    : NaN;

  const detailsValid = name.trim().length > 0 &&
    slugFormatValid &&
    slugAvailable === true &&
    !checkingSlug &&
    serviceType !== "" &&
    isHttpsUrl(endpointUrl) &&
    priceValid &&
    categorySlugs.size > 0;

  function reset() {
    setOpen(false);
    setState(initialState());
  }

  function toggleCategory(categorySlug: string) {
    setState((prev) => {
      const next = new Set(prev.categorySlugs);
      if (next.has(categorySlug)) next.delete(categorySlug);
      else next.add(categorySlug);
      return { ...prev, categorySlugs: next };
    });
  }

  async function handleContinue() {
    if (!workspace || serviceType === "") return;

    try {
      if (!serviceId) {
        const result = await createDraft.mutateAsync({
          ownerId: workspace.id,
          name: name.trim(),
          slug,
          serviceType,
          endpointUrl: endpointUrl.trim(),
          priceCredits,
          categorySlugs: Array.from(categorySlugs),
        });
        setState((prev) => ({
          ...prev,
          serviceId: result.serviceId,
          stage: "schemas",
        }));
      } else {
        await Promise.all([
          updateService.mutateAsync({
            name: name.trim(),
            slug,
            serviceType,
            endpointUrl: endpointUrl.trim(),
            priceCredits,
          }),
          updateCategories.mutateAsync(Array.from(categorySlugs)),
        ]);
        setState((prev) => ({ ...prev, stage: "schemas" }));
      }
    } catch {
      showToast("error", "Could not save the service. Try again.");
    }
  }

  function handleSchemaChange(tab: Tab, schema: Record<string, unknown>) {
    setState((prev) =>
      tab === "input"
        ? { ...prev, inputSchema: schema }
        : { ...prev, outputSchema: schema }
    );
  }

  async function handleDeleteDraft() {
    if (!serviceId) return;
    try {
      await deleteDraft.mutateAsync(serviceId);
      showToast("neutral", "Draft deleted");
      reset();
    } catch {
      showToast("error", "Could not delete the draft. Try again.");
    }
  }

  async function handlePublish() {
    if (!serviceId || serviceType === "") return;

    try {
      await publish.mutateAsync({
        slug,
        name: name.trim(),
        description: "",
        serviceType,
        categorySlugs: Array.from(categorySlugs),
        inputSchemaText: JSON.stringify(inputSchema),
        outputSchemaText: JSON.stringify(outputSchema),
        endpointUrl: endpointUrl.trim(),
        priceCredits,
        version: "1.0.0",
        status: "published",
      });

      showToast("success", "Service published");
      reset();
    } catch (error) {
      showToast(
        "error",
        error instanceof Error
          ? error.message
          : "Could not publish the service. Try again.",
      );
    }
  }

  return (
    <>
      <Button
        onClick={() => setOpen(true)}
        variant={isEmpty ? "primary" : "secondary"}
        className={isEmpty ? "" : "waitlist-arc border-none"}
      >
        Add service
      </Button>

      <Modal open={open} onClose={reset}>
        <div className="max-w-5xl w-full max-h-[85vh] overflow-y-auto rounded-3xl border border-fg/8 bg-bg p-6 shadow-xl">
          {stage === "details" && (
            <>
              <h2 className="text-lg font-semibold">Add service</h2>
              <p className="mt-1 text-sm text-fg/60">
                The basics first — we&apos;ll get to input and output shapes
                next.
              </p>

              <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-4">
                <TextField
                  label="Name"
                  value={name}
                  onChange={(e) => {
                    const nextName = e.target.value;
                    setState((prev) => ({
                      ...prev,
                      name: nextName,
                      slug: prev.slugTouched ? prev.slug : slugify(nextName),
                    }));
                  }}
                  placeholder="Weather Lookup"
                />

                <TextField
                  label="Slug"
                  value={slug}
                  onChange={(e) =>
                    setState((prev) => ({
                      ...prev,
                      slug: e.target.value.toLowerCase(),
                      slugTouched: true,
                    }))}
                  placeholder="weather-lookup"
                  error={slug && !slugFormatValid
                    ? "3-64 lowercase letters, numbers, and hyphens."
                    : slug && slugFormatValid && slugAvailable === false
                    ? "That slug is already in use."
                    : undefined}
                  helperText={slug && slugFormatValid && checkingSlug
                    ? "Checking availability…"
                    : slug && slugFormatValid && slugAvailable === true
                    ? "Available"
                    : undefined}
                />

                <SelectField
                  label="Type"
                  placeholder="Choose a type"
                  options={TYPE_OPTIONS}
                  value={serviceType}
                  onChange={(e) =>
                    setState((prev) => ({
                      ...prev,
                      serviceType: e.target.value as ServiceType,
                    }))}
                />

                <TextField
                  label="Price"
                  value={priceCentsText}
                  onChange={(e) =>
                    setState((prev) => ({
                      ...prev,
                      priceCentsText: e.target.value,
                    }))}
                  placeholder="2.5"
                  helperText="In cents, up to one decimal place. 0 is free."
                  error={priceCentsText && !priceValid
                    ? "Whole or one-decimal number, e.g. 2.5"
                    : undefined}
                />

                <TextField
                  label="Endpoint URL"
                  value={endpointUrl}
                  onChange={(e) =>
                    setState((prev) => ({
                      ...prev,
                      endpointUrl: e.target.value,
                    }))}
                  placeholder="https://api.example.com/v1/lookup"
                  wrapperClassName="md:col-span-2"
                  error={endpointUrl && !isHttpsUrl(endpointUrl)
                    ? "Must be a valid https URL."
                    : undefined}
                />

                <div className="md:col-span-2 flex flex-col gap-1.5">
                  <p className="text-sm font-medium text-fg/70 ml-2">
                    Categories<span className="text-red-500">*</span>
                  </p>
                  <div className="flex flex-wrap gap-x-4 gap-y-2 rounded-2xl border border-fg/8 p-3 max-h-40 overflow-y-auto">
                    {(categories ?? []).map((category) => (
                      <label
                        key={category.slug}
                        className="flex items-center gap-1.5 text-sm text-fg/80"
                      >
                        <input
                          type="checkbox"
                          checked={categorySlugs.has(category.slug)}
                          onChange={() => toggleCategory(category.slug)}
                        />
                        {category.label}
                      </label>
                    ))}
                  </div>
                </div>
              </div>

              <div className="mt-6 flex justify-end gap-2">
                <Button onClick={reset} variant="secondary">
                  Cancel
                </Button>
                <Button
                  onClick={handleContinue}
                  disabled={!detailsValid || createDraft.isPending ||
                    updateService.isPending}
                >
                  {(createDraft.isPending || updateService.isPending) && (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  )}
                  Continue
                </Button>
              </div>
            </>
          )}

          {stage === "schemas" && serviceId && (
            <>
              <div className="flex items-start justify-between">
                <div>
                  <h2 className="text-lg font-semibold">Define schemas</h2>
                  <p className="mt-1 text-sm text-fg/60">
                    Click and select, or write the JSON Schema by hand — they
                    stay in sync.
                  </p>
                </div>
              </div>

              <div className="mt-6">
                <ServiceSchemasStep
                  serviceId={serviceId}
                  initialInputSchema={inputSchema}
                  initialOutputSchema={outputSchema}
                  onSchemaChange={handleSchemaChange}
                />
              </div>

              {confirmDelete
                ? (
                  <div className="mt-6 flex items-center justify-between rounded-2xl border border-red-500/30 bg-red-500/5 p-3">
                    <p className="text-sm text-red-600 flex items-center gap-1.5">
                      <TriangleAlert size={16} />
                      Delete this draft? This can&apos;t be undone.
                    </p>
                    <div className="flex gap-2">
                      <Button
                        variant="ghost"
                        onClick={() =>
                          setState((prev) => ({ ...prev, confirmDelete: false }))}
                      >
                        Cancel
                      </Button>
                      <Button
                        onClick={handleDeleteDraft}
                        disabled={deleteDraft.isPending}
                        className="!bg-red-600 text-white"
                      >
                        {deleteDraft.isPending && (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        )}
                        Delete draft
                      </Button>
                    </div>
                  </div>
                )
                : (
                  <div className="mt-6 flex justify-between">
                    <Button
                      variant="secondary"
                      onClick={() =>
                        setState((prev) => ({ ...prev, stage: "details" }))}
                    >
                      Back
                    </Button>
                    <div className="flex gap-2">
                      <Button
                        variant="ghost"
                        onClick={() =>
                          setState((prev) => ({ ...prev, confirmDelete: true }))}
                        className="text-red-600 hover:bg-red-500/10"
                      >
                        <X className="h-4 w-4" />
                        Delete draft
                      </Button>
                      <Button onClick={handlePublish} disabled={publish.isPending}>
                        {publish.isPending
                          ? <Loader2 className="h-4 w-4 animate-spin" />
                          : <Check className="h-4 w-4" />}
                        Publish service
                      </Button>
                    </div>
                  </div>
                )}
            </>
          )}
        </div>
      </Modal>
    </>
  );
}
