"use client";

import { SetStateAction, useEffect, useRef, useState } from "react";
import { Loader2, TriangleAlert, X } from "lucide-react";
import { Modal } from "@/app/_shared/components/modal";
import { Button } from "@/app/_shared/components/button";
import { CodeEditor } from "@/app/_shared/components/code-editor";
import {
  SelectField,
  TextareaField,
  TextField,
} from "@/app/_shared/components/inputs";
import { showToast } from "@/app/_shared/components/toast";
import { workspaceQuery } from "@/lib/queries/identity";
import { serviceCategoriesQuery, ServiceCategory } from "@/lib/queries/agent";
import { SERVICE_TYPES, type ServiceType } from "../types";
import {
  useCheckSlugAvailable,
  useCreateDraftService,
  useDeleteDraftService,
  usePublishDraftService,
  useUpdateService,
  useUpdateServiceCategories,
} from "@/lib/queries/services";
import { withAllRequired } from "@/lib/schema/json-schema";
import {
  buildPayloadJson,
  type DraftFormState,
  EMPTY_SCHEMA_STATE,
  extractPayload,
  priceCreditsFromText,
  SchemaState,
  schemaStateToJson,
} from "./draft-payload";
import { ServiceSchemasStep } from "./service-schemas-step";
import { CategoryPicker } from "./category-picker";

export function toTitleCase(value: string): string {
  return value
    .toLowerCase()
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

const TYPE_OPTIONS = SERVICE_TYPES.map((type) => ({
  value: type,
  label: toTitleCase(type),
}));
const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/;
const PRICE_PATTERN = /^\d+(\.\d)?$/;
const AUTOSAVE_DELAY_MS = 500;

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

interface ModalState extends DraftFormState {
  serviceId: string | null;
  slugTouched: boolean;
  confirmDelete: boolean;
}

function initialState(): ModalState {
  return {
    serviceId: null,
    name: "",
    slug: "",
    description: "",
    slugTouched: false,
    serviceType: "",
    endpointUrl: "",
    priceCentsText: "0",
    categorySlugs: new Set<string>(),
    inputSchema: EMPTY_SCHEMA_STATE,
    outputSchema: EMPTY_SCHEMA_STATE,
    confirmDelete: false,
  };
}

export function CreateServiceModal({ isEmpty }: { isEmpty: boolean }) {
  const { data: workspace } = workspaceQuery();
  const { data: categories } = serviceCategoriesQuery();

  const [open, setOpen] = useState(false);
  const [state, setState] = useState(initialState);
  const {
    serviceId,
    name,
    slug,
    description,
    serviceType,
    endpointUrl,
    priceCentsText,
    categorySlugs,
    inputSchema,
    outputSchema,
    confirmDelete,
  } = state;

  // The code panel shows a derived view of `state` by default. While the user
  // is actively typing there, `typedCodeText` holds their raw (possibly
  // momentarily invalid) text instead, so we never fight their cursor by
  // reformatting mid-edit; it's cleared on blur, handing control back to the
  // derived view.
  const [typedCodeText, setTypedCodeText] = useState<string | null>(null);
  const [codeError, setCodeError] = useState<string | null>(null);
  const codeText = typedCodeText ??
    JSON.stringify(buildPayloadJson(state), null, 2);

  const [debouncedSlug, setDebouncedSlug] = useState(slug);
  useEffect(() => {
    const timeout = setTimeout(() => setDebouncedSlug(slug), 300);
    return () => clearTimeout(timeout);
  }, [slug]);

  const slugFormatValid = SLUG_PATTERN.test(slug);
  const { data: slugAvailable, isFetching: checkingSlug } =
    useCheckSlugAvailable(
      workspace?.id,
      debouncedSlug,
      serviceId,
    );

  const createDraft = useCreateDraftService();
  const updateService = useUpdateService(serviceId);
  const updateCategories = useUpdateServiceCategories(serviceId);
  const deleteDraft = useDeleteDraftService();
  const publish = usePublishDraftService();

  // Held in refs (updated post-render via effect, not during render) so the
  // autosave effect below can call the latest mutation without listing the
  // mutation objects as dependencies — those objects get a new identity on
  // every isPending flip, which would otherwise retrigger the effect at the
  // exact moment it fires and loop.
  const mutationsRef = useRef({ updateService, updateCategories });
  useEffect(() => {
    mutationsRef.current = { updateService, updateCategories };
  });

  const priceValid = PRICE_PATTERN.test(priceCentsText.trim());
  const priceCredits = priceCreditsFromText(priceCentsText);

  const detailsValid = name.trim().length > 0 &&
    slugFormatValid &&
    slugAvailable === true &&
    !checkingSlug &&
    serviceType !== "" &&
    isHttpsUrl(endpointUrl) &&
    priceValid &&
    categorySlugs.size > 0;

  // Creates the draft row the moment the columns the DB requires (NOT NULL,
  // no defaults) are all valid — no separate "Continue" step. Whatever schema
  // fields were sketched out before this fires come along in the same insert.
  useEffect(() => {
    if (serviceId || !workspace || !detailsValid || createDraft.isPending) {
      return;
    }

    createDraft.mutate(
      {
        ownerId: workspace.id,
        name: name.trim(),
        slug,
        description: description.trim(),
        serviceType: serviceType as ServiceType,
        endpointUrl: endpointUrl.trim(),
        priceCredits,
        categorySlugs: Array.from(categorySlugs),
        inputSchema: schemaStateToJson(inputSchema),
        outputSchema: schemaStateToJson(outputSchema),
      },
      {
        onSuccess: (result) =>
          setState((prev) => ({ ...prev, serviceId: result.serviceId })),
        onError: () => showToast("error", "Could not create the draft."),
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serviceId, workspace, detailsValid]);

  // Autosaves every change once the draft exists. Scalar columns only go out
  // while they're currently valid — if the user backs out a required field
  // mid-edit, we hold off writing it rather than tripping a DB constraint.
  useEffect(() => {
    if (!serviceId) return;

    const timeout = setTimeout(() => {
      const patch: Parameters<
        typeof mutationsRef.current.updateService.mutate
      >[0] = {
        description: description.trim(),
        inputSchema: schemaStateToJson(inputSchema),
        outputSchema: schemaStateToJson(outputSchema),
      };
      if (detailsValid) {
        patch.name = name.trim();
        patch.slug = slug;
        patch.serviceType = serviceType as ServiceType;
        patch.endpointUrl = endpointUrl.trim();
        patch.priceCredits = priceCredits;
      }

      mutationsRef.current.updateService.mutate(patch, {
        onError: () => showToast("error", "Could not save changes."),
      });

      if (detailsValid) {
        mutationsRef.current.updateCategories.mutate(
          Array.from(categorySlugs),
          {
            onError: () => showToast("error", "Could not save categories."),
          },
        );
      }
    }, AUTOSAVE_DELAY_MS);

    return () => clearTimeout(timeout);
  }, [
    serviceId,
    name,
    slug,
    description,
    serviceType,
    endpointUrl,
    priceCentsText,
    categorySlugs,
    inputSchema,
    outputSchema,
    detailsValid,
    priceCredits,
  ]);

  function reset() {
    setOpen(false);
    setState(initialState());
    setTypedCodeText(null);
    setCodeError(null);
  }

  function toggleCategory(categorySlug: string) {
    setState((prev) => {
      const next = new Set(prev.categorySlugs);
      if (next.has(categorySlug)) next.delete(categorySlug);
      else next.add(categorySlug);
      return { ...prev, categorySlugs: next };
    });
  }

  function handleCodeChange(text: string) {
    setTypedCodeText(text);

    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      setCodeError("Invalid JSON.");
      return;
    }
    setCodeError(null);

    const extracted = extractPayload(parsed);
    setState((prev) => ({
      ...prev,
      ...(extracted.name !== undefined && { name: extracted.name }),
      ...(extracted.slug !== undefined && {
        slug: extracted.slug,
        slugTouched: true,
      }),
      ...(extracted.description !== undefined && {
        description: extracted.description,
      }),
      ...(extracted.serviceType !== undefined && {
        serviceType: extracted.serviceType,
      }),
      ...(extracted.endpointUrl !== undefined && {
        endpointUrl: extracted.endpointUrl,
      }),
      ...(extracted.priceCentsText !== undefined && {
        priceCentsText: extracted.priceCentsText,
      }),
      ...(extracted.categorySlugs !== undefined && {
        categorySlugs: extracted.categorySlugs,
      }),
      ...(extracted.inputSchema !== undefined && {
        inputSchema: extracted.inputSchema,
      }),
      ...(extracted.outputSchema !== undefined && {
        outputSchema: {
          ...extracted.outputSchema,
          fields: withAllRequired(extracted.outputSchema.fields),
        },
      }),
    }));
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
        description: description.trim(),
        serviceType,
        categorySlugs: Array.from(categorySlugs),
        inputSchemaText: JSON.stringify(schemaStateToJson(inputSchema)),
        outputSchemaText: JSON.stringify(schemaStateToJson(outputSchema)),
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

  const savingStatus = updateService.isPending || updateCategories.isPending ||
      createDraft.isPending
    ? "Saving…"
    : serviceId
    ? "Draft saved"
    : "Not saved yet";

  if (!open) {
    return (
      <Button
        onClick={() => setOpen(true)}
        variant={isEmpty ? "primary" : "secondary"}
        className={isEmpty ? "" : "waitlist-arc border-none"}
      >
        Add service
      </Button>
    );
  }

  return (
    <>
      <Modal open={open} onClose={reset} size="full">
        <div className="h-full w-full flex overflow-hidden rounded-4xl border border-fg/8 bg-bg shadow-xl">
          {/* Left Pane */}
          <FormPanel
            name={name}
            slug={slug}
            description={description}
            slugAvailable={slugAvailable}
            checkingSlug={checkingSlug}
            endpointUrl={endpointUrl}
            priceCentsText={priceCentsText}
            categories={categories}
            confirmDelete={confirmDelete}
            serviceType={serviceType}
            priceValid={priceValid}
            categorySlugs={categorySlugs}
            slugFormatValid={slugFormatValid}
            isDeleting={deleteDraft.isPending}
            detailsValid={detailsValid}
            serviceId={serviceId}
            isPublishing={publish.isPending}
            inputSchema={inputSchema}
            outputSchema={outputSchema}
            toggleCategory={toggleCategory}
            handlePublish={handlePublish}
            handleDeleteDraft={handleDeleteDraft}
            setState={setState}
          />
          <CodePanel
            codeError={codeError}
            reset={reset}
            codeText={codeText}
            setTypedCodeText={setTypedCodeText}
            handleCodeChange={handleCodeChange}
          />
        </div>
      </Modal>
    </>
  );
}

function FormPanel(
  {
    name,
    slug,
    description,
    slugAvailable,
    checkingSlug,
    endpointUrl,
    priceCentsText,
    categories,
    confirmDelete,
    serviceType,
    priceValid,
    categorySlugs,
    slugFormatValid,
    isDeleting,
    detailsValid,
    serviceId,
    isPublishing,
    inputSchema,
    outputSchema,
    toggleCategory,
    handlePublish,
    handleDeleteDraft,
    setState,
  }: {
    name: string;
    slug: string;
    description: string;
    priceCentsText: string;
    endpointUrl: string;
    serviceId: string | null;
    categorySlugs: Set<string>;
    slugFormatValid: boolean;
    slugAvailable?: boolean;
    detailsValid: boolean;
    confirmDelete: boolean;
    categories: ServiceCategory[] | undefined;
    serviceType: ServiceType | "";
    inputSchema: SchemaState;
    outputSchema: SchemaState;
    checkingSlug: boolean;
    priceValid: boolean;
    isDeleting: boolean;
    isPublishing: boolean;
    toggleCategory: (v: string) => void;
    handleDeleteDraft: () => void;
    handlePublish: () => void;
    setState: (value: SetStateAction<ModalState>) => void;
  },
) {
  return (
    <div className="grid min-h-0 flex-1 overflow-hidden">
      <div className="px-8 pt-6">
        <h2 className="text-lg font-semibold">Add service</h2>
      </div>
      <div className="flex flex-col gap-6 overflow-y-auto p-6">
        <div className="flex flex-col gap-6 w-full max-w-sm mx-auto">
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
              : "Unique identifier"}
          />

          <TextareaField
            label="Description"
            value={description}
            className="rounded-3xl!"
            onChange={(e) =>
              setState((prev) => ({
                ...prev,
                description: e.target.value,
              }))}
            placeholder="What this service does, and why agents would call it."
            rows={3}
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
            label="Price per request (in cents)"
            value={priceCentsText}
            onChange={(e) =>
              setState((prev) => ({
                ...prev,
                priceCentsText: e.target.value,
              }))}
            placeholder="2.5"
            helperText="Up to one decimal place"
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

          <div className="flex flex-col gap-1.5 md:col-span-2">
            <p className="ml-2 text-sm font-medium text-fg/70">
              Categories<span className="text-red-500">*</span>
            </p>
            <CategoryPicker
              allCategories={categories ?? []}
              selected={categorySlugs}
              onToggle={toggleCategory}
            />
          </div>
        </div>

        <div className="pt-6 w-full max-w-sm mx-auto">
          <ServiceSchemasStep
            inputFields={inputSchema.fields}
            inputLossy={inputSchema.lossy}
            onInputChange={(fields) =>
              setState((prev) => ({
                ...prev,
                inputSchema: {
                  fields,
                  lossy: false,
                  raw: prev.inputSchema.raw,
                },
              }))}
            outputFields={outputSchema.fields}
            outputLossy={outputSchema.lossy}
            onOutputChange={(fields) =>
              setState((prev) => ({
                ...prev,
                outputSchema: {
                  fields: withAllRequired(fields),
                  lossy: false,
                  raw: prev.outputSchema.raw,
                },
              }))}
          />
        </div>
        <div className="shrink-0 w-full max-w-sm mx-auto py-4">
          {confirmDelete
            ? (
              <div className="flex flex-col gap-4 rounded-3xl border border-red-500/30 bg-red-500/5 p-3 pt-4">
                <p className="flex items-center gap-2 pl-2 text-sm text-red-600">
                  <TriangleAlert size={16} />
                  Delete this draft? This can&apos;t be undone.
                </p>
                <div className="flex justify-between gap-2">
                  <Button
                    variant="ghost"
                    className="!py-2"
                    onClick={() =>
                      setState((prev) => ({
                        ...prev,
                        confirmDelete: false,
                      }))}
                  >
                    Cancel
                  </Button>
                  <Button
                    onClick={handleDeleteDraft}
                    disabled={isDeleting}
                    className="!bg-red-600 !py-2 text-white"
                  >
                    {isDeleting && <Loader2 className="h-4 w-4 animate-spin" />}
                    Delete draft
                  </Button>
                </div>
              </div>
            )
            : (
              <div className="flex justify-between">
                <Button
                  variant="ghost"
                  onClick={() =>
                    setState((prev) => ({
                      ...prev,
                      confirmDelete: true,
                    }))}
                  disabled={!serviceId}
                  className="text-red-600 hover:bg-red-500/10"
                >
                  Delete draft
                </Button>
                <Button
                  onClick={handlePublish}
                  disabled={!serviceId || !detailsValid ||
                    isPublishing}
                >
                  {isPublishing && <Loader2 className="h-4 w-4 animate-spin" />}
                  Publish service
                </Button>
              </div>
            )}
        </div>
      </div>
    </div>
  );
}

function CodePanel(
  { codeError, reset, codeText, setTypedCodeText, handleCodeChange }: {
    codeError: string | null;
    codeText: string;
    handleCodeChange: (v: string) => void;
    setTypedCodeText: (value: SetStateAction<string | null>) => void;
    reset: () => void;
  },
) {
  return (
    <div className="flex min-h-0 p-3 shrink-0 bg-fg/5 w-1/2 flex-col">
      <div className="w-full flex items-center gap-3 justify-between">
        <p className="mb-2 pl-2 shrink-0 text-xs font-medium text-fg/50">
          service.json
        </p>
        <button
          type="button"
          onClick={reset}
          aria-label="Close"
          className="rounded-full p-2 hover:bg-fg/5"
        >
          <X className="h-5 w-5" />
        </button>
      </div>
      <div className="min-h-0 flex-1">
        <CodeEditor
          value={codeText}
          onChange={handleCodeChange}
          height="100%"
          className="h-full"
          onBlur={() => setTypedCodeText(null)}
        />
      </div>
      {codeError && (
        <div className="py-2 px-3 w-full rounded-full mb-2 bg-red-500/10">
          <p className="shrink-0 text-xs text-red-500">
            {codeError} It&apos;s typically safer to use the form instead.
          </p>
        </div>
      )}
    </div>
  );
}
