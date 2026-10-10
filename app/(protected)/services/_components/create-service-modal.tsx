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
  type ServiceDetail,
  useCheckSlugAvailable,
  useCreateDraftService,
  useDeleteDraftService,
  usePublishDraftService,
  useUpdateService,
  useUpdateServiceCategories,
} from "@/lib/queries/services";
import { withAllRequired } from "@/lib/schema/json-schema";
import {
  DEFAULT_SERVICE_METHOD,
  flatInputProblems,
  SERVICE_METHODS,
  type ServiceMethod,
} from "@/lib/schema/flat-input";
import {
  buildPayloadJson,
  type DraftFormState,
  EMPTY_SCHEMA_STATE,
  extractPayload,
  // priceCreditsFromText,
  SchemaState,
  schemaStateFromJson,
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
const METHOD_OPTIONS = SERVICE_METHODS.map((method) => ({
  value: method,
  label: method,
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

// No query or fragment: a GET service's input becomes the query string. The
// services_endpoint_no_query constraint enforces the same rule.
function isHttpsUrl(value: string): boolean {
  if (!value.startsWith("https://") || /[?#]/.test(value)) return false;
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
    instructions: "",
    slugTouched: false,
    serviceType: "",
    endpointUrl: "",
    method: DEFAULT_SERVICE_METHOD,
    priceCentsText: "0",
    categorySlugs: new Set<string>(),
    inputSchema: EMPTY_SCHEMA_STATE,
    outputSchema: EMPTY_SCHEMA_STATE,
    confirmDelete: false,
  };
}

function stateFromService(service: ServiceDetail): ModalState {
  return {
    serviceId: service.id,
    name: service.name,
    slug: service.slug,
    description: service.description,
    instructions: service.instructions ?? "",
    slugTouched: true,
    serviceType: service.service_type,
    endpointUrl: service.endpoint_url,
    method: service.method,
    priceCentsText: (service.price_credits / 100).toString(),
    categorySlugs: new Set(
      service.service_category_assignments.map((a) => a.category_slug),
    ),
    inputSchema: schemaStateFromJson(service.input_schema),
    outputSchema: schemaStateFromJson(service.output_schema),
    confirmDelete: false,
  };
}

export interface CreateServiceModalProps {
  /** Uncontrolled create flow: renders its own "Add service" trigger. */
  isEmpty?: boolean;
  /** Edit flow: preloads this service's values and is controlled via `open`/
   * `onClose` instead of rendering its own trigger. A draft still autosaves
   * and publishes as usual; a published or disabled service instead requires
   * an explicit "Save changes", which goes through the same publish_service
   * path (preserving its current status) rather than autosaving live edits. */
  editingService?: ServiceDetail;
  open?: boolean;
  onClose?: () => void;
  /** Edit flow only: called after the draft is deleted from inside the modal,
   * so the caller (the service detail page) can navigate away. */
  onDeleted?: () => void;
}

export function CreateServiceModal({
  isEmpty,
  editingService,
  open: controlledOpen,
  onClose: onControlledClose,
  onDeleted,
}: CreateServiceModalProps) {
  const { data: workspace } = workspaceQuery();
  const { data: categories } = serviceCategoriesQuery();

  const isControlled = editingService !== undefined;
  const mode: "create" | "edit-draft" | "edit-live" = !editingService
    ? "create"
    : editingService.status === "draft"
    ? "edit-draft"
    : "edit-live";

  const [internalOpen, setInternalOpen] = useState(false);
  const open = isControlled ? controlledOpen ?? false : internalOpen;

  const [state, setState] = useState<ModalState>(() =>
    editingService ? stateFromService(editingService) : initialState()
  );

  const {
    serviceId,
    name,
    slug,
    description,
    instructions,
    serviceType,
    endpointUrl,
    method,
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

  // Controlled (edit) mode stays mounted between opens, so refresh the form
  // from the latest service data each time it opens rather than only once.
  // Adjusted during render (React's recommended way to reset state on a prop
  // change) rather than in an effect, same pattern Modal itself uses for its
  // open/close phase — an effect here would set state synchronously and
  // trigger an extra cascading render.
  const [prevOpen, setPrevOpen] = useState(open);
  if (isControlled && open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setState(
        editingService ? stateFromService(editingService) : initialState(),
      );
      setTypedCodeText(null);
      setCodeError(null);
    }
  }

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
  const priceCents = Number(priceCentsText);

  // A GET sends the input as query parameters, so nested fields can't go out.
  // Blocks publishing, not the draft: the user may be mid-way through
  // switching to POST.
  const inputFlatError = method === "GET" &&
      flatInputProblems(schemaStateToJson(inputSchema)).length > 0
    ? "GET sends input as query parameters, so every input field must be text, a number, true-or-false, or a list of those. Switch to POST for nested input."
    : undefined;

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
        instructions,
        serviceType: serviceType as ServiceType,
        endpointUrl: endpointUrl.trim(),
        method,
        priceCents,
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
  // Skipped for a published/disabled service being edited: those changes are
  // live-consequential, so they wait for an explicit "Save changes" instead
  // (see handleSubmit), which goes through publish_service rather than a raw
  // row patch.
  useEffect(() => {
    if (!serviceId || mode === "edit-live") return;

    const timeout = setTimeout(() => {
      const patch: Parameters<
        typeof mutationsRef.current.updateService.mutate
      >[0] = {
        description: description.trim(),
        instructions,
        inputSchema: schemaStateToJson(inputSchema),
        outputSchema: schemaStateToJson(outputSchema),
      };
      if (detailsValid) {
        patch.name = name.trim();
        patch.slug = slug;
        patch.serviceType = serviceType as ServiceType;
        patch.endpointUrl = endpointUrl.trim();
        patch.method = method;
        patch.priceCents = priceCents;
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
    mode,
    name,
    slug,
    description,
    instructions,
    serviceType,
    endpointUrl,
    method,
    priceCentsText,
    categorySlugs,
    inputSchema,
    outputSchema,
    detailsValid,
    priceCents,
  ]);

  function reset() {
    if (isControlled) {
      onControlledClose?.();
    } else {
      setInternalOpen(false);
      setState(initialState());
    }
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
      ...(extracted.instructions !== undefined && {
        instructions: extracted.instructions,
      }),
      ...(extracted.serviceType !== undefined && {
        serviceType: extracted.serviceType,
      }),
      ...(extracted.endpointUrl !== undefined && {
        endpointUrl: extracted.endpointUrl,
      }),
      ...(extracted.method !== undefined && { method: extracted.method }),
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
      onDeleted?.();
    } catch {
      showToast("error", "Could not delete the draft. Try again.");
    }
  }

  // Handles both "Publish service" (create / edit-draft, status becomes
  // published) and "Save changes" (edit-live, status stays whatever it
  // already was) — both go through publish_service so a live edit still gets
  // validated and content-hashed the same way a first publish does.
  async function handleSubmit() {
    if (!serviceId || serviceType === "") return;

    const status = mode === "edit-live" ? editingService!.status : "published";

    try {
      await publish.mutateAsync({
        slug,
        name: name.trim(),
        description: description.trim(),
        instructions,
        serviceType,
        categorySlugs: Array.from(categorySlugs),
        inputSchemaText: JSON.stringify(schemaStateToJson(inputSchema)),
        outputSchemaText: JSON.stringify(schemaStateToJson(outputSchema)),
        endpointUrl: endpointUrl.trim(),
        method,
        priceCents,
        version: "1.0.0",
        status,
      });

      showToast(
        "success",
        mode === "edit-live" ? "Changes saved" : "Service published",
      );
      reset();
    } catch (error) {
      showToast(
        "error",
        error instanceof Error
          ? error.message
          : "Could not save the service. Try again.",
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
    // Controlled (edit) mode has no trigger of its own — the caller decides
    // when it's visible.
    if (isControlled) return null;

    return (
      <Button
        onClick={() => setInternalOpen(true)}
        variant={isEmpty ? "primary" : "secondary"}
        className={isEmpty ? "" : "waitlist-arc border-none"}
      >
        Add service
      </Button>
    );
  }

  const title = mode === "edit-live"
    ? "Edit service"
    : mode === "edit-draft"
    ? "Edit draft"
    : "Add service";
  const submitLabel = mode === "edit-live" ? "Save changes" : "Publish service";
  const canDelete = mode !== "edit-live";

  return (
    <>
      <Modal open={open} onClose={reset} size="full">
        <div className="h-full w-full flex overflow-hidden rounded-4xl spectrum-border bg-bg shadow-xl">
          {/* Left Pane */}
          <FormPanel
            title={title}
            name={name}
            slug={slug}
            description={description}
            instructions={instructions}
            slugAvailable={slugAvailable}
            checkingSlug={checkingSlug}
            endpointUrl={endpointUrl}
            method={method}
            inputFlatError={inputFlatError}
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
            canDelete={canDelete}
            submitLabel={submitLabel}
            isSubmitting={publish.isPending}
            inputSchema={inputSchema}
            outputSchema={outputSchema}
            toggleCategory={toggleCategory}
            handleSubmit={handleSubmit}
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
    title,
    name,
    slug,
    description,
    instructions,
    slugAvailable,
    checkingSlug,
    endpointUrl,
    method,
    inputFlatError,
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
    canDelete,
    submitLabel,
    isSubmitting,
    inputSchema,
    outputSchema,
    toggleCategory,
    handleSubmit,
    handleDeleteDraft,
    setState,
  }: {
    title: string;
    name: string;
    slug: string;
    description: string;
    instructions: string;
    priceCentsText: string;
    endpointUrl: string;
    method: ServiceMethod;
    /** Set when the method is GET and the input schema can't be a query string. */
    inputFlatError?: string;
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
    /** False for a live (published/disabled) service being edited — there's
     * no "draft" to delete there. */
    canDelete: boolean;
    submitLabel: string;
    isSubmitting: boolean;
    toggleCategory: (v: string) => void;
    handleDeleteDraft: () => void;
    handleSubmit: () => void;
    setState: (value: SetStateAction<ModalState>) => void;
  },
) {
  return (
    <div className="grid min-h-0 flex-1 overflow-hidden">
      <div className="px-8 pt-6">
        <h2 className="text-lg font-semibold">{title}</h2>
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

          <TextareaField
            label="Instructions (optional)"
            value={instructions}
            className="rounded-3xl!"
            onChange={(e) =>
              setState((prev) => ({
                ...prev,
                instructions: e.target.value,
              }))}
            placeholder="How agents should use this service, e.g. call search-organisations first and pass its id."
            helperText="Agents read this before calling. Leave blank if the description says enough."
            error={instructions.trim().length > 2000
              ? "Keep it to 2,000 characters or fewer."
              : undefined}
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
              ? "Must be a valid https URL with no query string."
              : undefined}
          />

          <SelectField
            label="Method"
            options={METHOD_OPTIONS}
            value={method}
            onChange={(e) =>
              setState((prev) => ({
                ...prev,
                method: e.target.value as ServiceMethod,
              }))}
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
            inputError={inputFlatError}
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
          {confirmDelete && canDelete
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
              <div
                className={`flex ${
                  canDelete ? "justify-between" : "justify-end"
                }`}
              >
                {canDelete && (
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
                )}
                <Button
                  onClick={handleSubmit}
                  disabled={!serviceId || !detailsValid ||
                    inputFlatError !== undefined ||
                    instructions.trim().length > 2000 || isSubmitting}
                >
                  {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
                  {submitLabel}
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
          varis.json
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
