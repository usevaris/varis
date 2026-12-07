import { createHmac, timingSafeEqual } from "node:crypto";

// Reading what the publishing app's webhook receives: the signature, and the
// few fields Varis needs from each event. Pure functions, no I/O.
//
// https://docs.github.com/en/webhooks/using-webhooks/validating-webhook-deliveries
// https://docs.github.com/en/webhooks/webhook-events-and-payloads#push

/**
 * True when `header` (X-Hub-Signature-256) is `sha256=` plus the hex
 * HMAC-SHA256 of the raw body under the webhook secret. Compared in constant
 * time. False for a missing or malformed header.
 */
export function isValidWebhookSignature(
  rawBody: string,
  header: string | null,
  secret: string,
): boolean {
  if (!header?.startsWith("sha256=")) return false;
  const expected = Buffer.from(
    `sha256=${createHmac("sha256", secret).update(rawBody, "utf8").digest("hex")}`,
  );
  const given = Buffer.from(header);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** A push Varis should publish from, as record_github_delivery takes it. */
export type PushDelivery = {
  installationId: number;
  repositoryId: number;
  repositoryFullName: string;
  headSha: string;
  ref: string;
  senderGithubId: number;
  senderLogin: string;
};

export type ReadPushResult =
  | { kind: "publish"; push: PushDelivery }
  /** Not a push Varis publishes from. `reason` goes in the response. */
  | { kind: "ignore"; reason: "branch_deleted" | "not_default_branch" | "malformed" };

/**
 * Reads a push event. Only a push that leaves a new commit on the
 * repository's default branch publishes (Q15); a deleted branch, a push to
 * any other branch, and a tag push are ignored.
 */
export function readPushEvent(payload: unknown): ReadPushResult {
  const p = asRecord(payload);
  const repository = asRecord(p?.repository);
  const sender = asRecord(p?.sender);
  const installation = asRecord(p?.installation);

  const ref = p?.ref;
  const after = p?.after;
  const defaultBranch = repository?.default_branch;

  if (
    typeof ref !== "string" ||
    typeof after !== "string" ||
    typeof defaultBranch !== "string" ||
    !isPositiveInteger(installation?.id) ||
    !isPositiveInteger(repository?.id) ||
    typeof repository?.full_name !== "string" ||
    !isPositiveInteger(sender?.id) ||
    typeof sender?.login !== "string"
  ) {
    return { kind: "ignore", reason: "malformed" };
  }

  // A deleted branch's push has deleted: true and an all-zero `after`.
  if (p?.deleted === true || /^0+$/.test(after)) {
    return { kind: "ignore", reason: "branch_deleted" };
  }
  if (ref !== `refs/heads/${defaultBranch}`) {
    return { kind: "ignore", reason: "not_default_branch" };
  }

  return {
    kind: "publish",
    push: {
      installationId: installation!.id as number,
      repositoryId: repository.id as number,
      repositoryFullName: repository.full_name,
      headSha: after,
      ref,
      senderGithubId: sender.id as number,
      senderLogin: sender.login,
    },
  };
}

/** What happened to an installation, from the installation event. */
export type InstallationChange = {
  installationId: number;
  action: "deleted" | "suspend" | "unsuspend";
};

/**
 * Reads an installation event. Null for the actions Varis doesn't record:
 * created (the setup callback connects an installation, not the webhook) and
 * new_permissions_accepted.
 */
export function readInstallationEvent(payload: unknown): InstallationChange | null {
  const p = asRecord(payload);
  const installation = asRecord(p?.installation);
  const action = p?.action;
  if (!isPositiveInteger(installation?.id)) return null;
  if (action !== "deleted" && action !== "suspend" && action !== "unsuspend") return null;
  return { installationId: installation!.id as number, action };
}

/** A re-run of one of Varis's check runs, from the check_run event. */
export type CheckRunRerun = { checkRunId: number; installationId: number };

/**
 * Reads a check_run event. Only `rerequested` matters: someone clicked
 * Re-run on the Varis check. GitHub sends it only to the app that created
 * the check run. Its sender may be GitHub's ghost user, so it's not read.
 */
export function readCheckRunRerun(payload: unknown): CheckRunRerun | null {
  const p = asRecord(payload);
  const checkRun = asRecord(p?.check_run);
  const installation = asRecord(p?.installation);
  if (p?.action !== "rerequested") return null;
  if (!isPositiveInteger(checkRun?.id) || !isPositiveInteger(installation?.id)) return null;
  return { checkRunId: checkRun!.id as number, installationId: installation!.id as number };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function isPositiveInteger(value: unknown): boolean {
  return Number.isSafeInteger(value) && (value as number) > 0;
}
