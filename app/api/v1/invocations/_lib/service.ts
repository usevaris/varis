// Loading the service an agent asked for, and checking the input against it.
// Nothing is written and nothing is charged here.

import { describeErrors, validatorsFor } from "@/lib/gateway/validators";
import { type InvokeContext, reportGatewayError } from "./context";
import { fail, internalError, type InvokeFailure } from "./errors";

type ServiceRow = {
  id: string;
  status: string;
  endpoint_url: string;
  method: "GET" | "POST";
  input_schema: unknown;
  output_schema: unknown;
  content_hash: string | null;
};

export type InvocableService = {
  service: ServiceRow;
  validators: ReturnType<typeof validatorsFor>;
};

/**
 * The published service and its compiled validators, once `input` matches
 * its input schema.
 */
export async function loadInvocableService(
  context: InvokeContext,
  input: unknown,
): Promise<InvocableService | InvokeFailure> {
  const { requestId } = context;
  const { data: service, error } = await context.admin
    .from("services")
    .select(
      "id, status, endpoint_url, method, input_schema, output_schema, content_hash",
    )
    .eq("id", context.serviceId)
    .maybeSingle<ServiceRow>();

  if (error) {
    reportGatewayError(context, "service_lookup", "service lookup failed", error);
    return internalError(requestId);
  }

  if (!service) {
    return fail(requestId, 404, "not_found", "Service not found.");
  }

  if (service.status !== "published") {
    return fail(
      requestId,
      409,
      "service_not_invocable",
      "This service is not published and cannot be invoked.",
    );
  }

  const validators = compileValidators(context, service);
  if (!validators) {
    // The provider's declared schema does not compile, so no call could ever
    // succeed. Their fault, hence provider_error rather than a 400.
    return fail(
      requestId,
      502,
      "provider_error",
      "This service's schema is invalid. The provider must fix it.",
    );
  }

  if (!validators.input(input)) {
    return fail(
      requestId,
      400,
      "input_schema_violation",
      "input does not match the service's expected input schema.",
      { details: describeErrors(validators.input.errors) },
    );
  }

  return { service, validators };
}

function compileValidators(
  context: InvokeContext,
  service: ServiceRow,
): InvocableService["validators"] | null {
  try {
    return validatorsFor(service);
  } catch (err) {
    // Publishing validates the schema, so this is a hole in that check.
    reportGatewayError(
      context,
      "schema_compile",
      "service schema does not compile",
      err,
    );
    return null;
  }
}
