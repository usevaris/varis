import "server-only";
import {
  githubPushEmail,
  type PushDetails,
  type PushWords,
  pushFailureWords,
  pushRejectionWords,
  pushReportWords,
} from "@/lib/email/github-push";
import { queueEmail } from "@/lib/email/queue";
import { reportError } from "@/lib/error-reporting";
import { adminClient } from "@/lib/supabase/admin";
import { installationToken } from "./api";
import { publishPush } from "./publish-push";
import { completeCheckRun, startCheckRun } from "./repository";

// Processing a push from the publishing app, after the webhook has recorded
// it and answered GitHub.
//
// HOW A PUSH FLOWS
//   1. The webhook (app/api/webhooks/github) checks the signature, records
//      the push in github_deliveries, answers 202, and calls
//      processGithubDelivery in after().
//   2. processGithubDelivery claims the delivery, starts an in-progress check
//      run on the commit, and finds the publisher: the webhook's sender,
//      matched by GitHub user ID to a Varis user, who must be a member of the
//      owner. Never the commit author email.
//   3. A member's push goes to publishPush, which publishes the commit's
//      skills; the check run reports each one, and the member who connected
//      the account gets an email when one needs them. Anyone else's push is
//      rejected: the check run fails, and that member gets an email.
//
// RETRIES. GitHub never redelivers on its own. A run that dies leaves the
// delivery pending; once its lease runs out, the retry-github-deliveries job
// claims it again. Each claim is an attempt; after MAX_ATTEMPTS, the delivery
// is marked failed, the check run says so, the member who connected the
// account gets an email, and Sentry hears about it.
//
// RE-RUNS. Re-running the Varis check on GitHub reopens the delivery
// (rerunGithubDelivery) and processes it again as a new attempt, with a new
// check run. The publisher is still the original push's sender: GitHub may
// name its placeholder ghost user as the sender of a re-run.
//
// SAFE TO REPEAT. A retry reuses the check run the first try created, and
// each email's idempotency key names the delivery and its check run.

/** How long a run holds a delivery. Longer than any run: the job routes stop at 60 s. */
export const LEASE_SECONDS = 300;

/** Claims before a delivery is given up on: about 25 minutes of tries. */
export const MAX_ATTEMPTS = 5;

/** Deliveries one retry run processes, one after another. */
export const RETRY_BATCH_SIZE = 10;

type ClaimedDelivery = {
  id: string;
  installation_id: number;
  owner_id: string;
  owner_name: string;
  connected_by_user_id: string;
  repository_id: number;
  repository_full_name: string;
  head_sha: string;
  ref: string;
  sender_github_id: number;
  sender_login: string;
  check_run_id: number | null;
  attempts: number;
};

export type DeliveryRunResult =
  /** Another run holds it, or it's finished. */
  | "not_claimed"
  | "accepted"
  | "unknown_sender"
  | "not_member"
  /** This try failed; a later one will try again. */
  | "errored"
  /** Out of tries. */
  | "gave_up";

/** Processes one recorded push. Never throws. */
export async function processGithubDelivery(deliveryId: string): Promise<DeliveryRunResult> {
  let delivery: ClaimedDelivery | null;
  try {
    delivery = await claim(deliveryId);
  } catch (err) {
    reportError(err, { where: "github_delivery.claim" });
    return "errored";
  }
  if (!delivery) return "not_claimed";

  if (delivery.attempts > MAX_ATTEMPTS) return giveUp(delivery);

  try {
    return await run(delivery);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[github-delivery] attempt failed", {
      deliveryId,
      attempt: delivery.attempts,
      message,
    });
    await adminClient().rpc("record_github_delivery_error", {
      arg_delivery_id: deliveryId,
      arg_error: message,
    });
    reportError(err, { where: "github_delivery.run" });
    return "errored";
  }
}

/**
 * Processes every delivery that's due: the ones no webhook run finished. For
 * the retry-github-deliveries job.
 */
export async function retryGithubDeliveries(): Promise<Record<DeliveryRunResult, number>> {
  const report: Record<DeliveryRunResult, number> = {
    not_claimed: 0,
    accepted: 0,
    unknown_sender: 0,
    not_member: 0,
    errored: 0,
    gave_up: 0,
  };

  const { data, error } = await adminClient().rpc("due_github_deliveries", {
    arg_limit: RETRY_BATCH_SIZE,
  });
  if (error) throw new Error(`due_github_deliveries failed: ${error.code}`);

  for (const id of (data ?? []) as string[]) {
    report[await processGithubDelivery(id)]++;
  }
  return report;
}

/**
 * Reopens the delivery behind a re-run check run, for the webhook to process
 * again. Returns its ID, or null when there's nothing to re-run.
 */
export async function rerunGithubDelivery(
  checkRunId: number,
  installationId: number,
): Promise<string | null> {
  const { data, error } = await adminClient().rpc("rerun_github_delivery", {
    arg_check_run_id: checkRunId,
    arg_installation_id: installationId,
  });
  if (error) throw new Error(`rerun_github_delivery failed: ${error.code}`);
  return (data as string | null) ?? null;
}

/** One try: check run, publisher, then publish or reject. */
async function run(delivery: ClaimedDelivery): Promise<DeliveryRunResult> {
  const token = await installationToken(delivery.installation_id);
  const checkRunId = await ensureCheckRun(token, delivery);

  const publisher = await identifyPublisher(delivery);
  if (publisher.outcome !== "accepted") {
    await rejectPush(token, checkRunId, delivery, publisher.outcome);
    await finish(delivery.id, "done", publisher.outcome, publisher.userId, null);
    return publisher.outcome;
  }

  const result = await publishPush({
    token,
    deliveryId: delivery.id,
    installationId: delivery.installation_id,
    ownerId: delivery.owner_id,
    publisherUserId: publisher.userId,
    repositoryId: delivery.repository_id,
    repositoryFullName: delivery.repository_full_name,
    headSha: delivery.head_sha,
    ref: delivery.ref,
  });
  await completeCheckRun(token, delivery.repository_full_name, checkRunId, result.check);

  if (result.emailParagraphs) {
    await emailConnectingMember(delivery, {
      words: pushReportWords({ ...pushDetails(delivery), title: result.check.title }, result.emailParagraphs),
      badge: "Needs attention",
      idempotencyKey: `github-push-report-${delivery.id}-${checkRunId}`,
    });
  }

  await finish(delivery.id, "done", "accepted", publisher.userId, null);
  return "accepted";
}

async function claim(deliveryId: string): Promise<ClaimedDelivery | null> {
  const { data, error } = await adminClient().rpc("claim_github_delivery", {
    arg_delivery_id: deliveryId,
    arg_lease_seconds: LEASE_SECONDS,
  });
  if (error) throw new Error(`claim_github_delivery failed: ${error.code}`);
  return ((data ?? []) as ClaimedDelivery[])[0] ?? null;
}

/** The check run a first try started, or a new one. */
async function ensureCheckRun(token: string, delivery: ClaimedDelivery): Promise<number> {
  if (delivery.check_run_id) return delivery.check_run_id;

  const id = await startCheckRun(token, delivery.repository_full_name, delivery.head_sha);
  const { error } = await adminClient().rpc("set_github_delivery_check_run", {
    arg_delivery_id: delivery.id,
    arg_check_run_id: id,
  });
  if (error) throw new Error(`set_github_delivery_check_run failed: ${error.code}`);
  delivery.check_run_id = id;
  return id;
}

type Publisher =
  | { outcome: "accepted"; userId: string }
  | { outcome: "unknown_sender"; userId: null }
  | { outcome: "not_member"; userId: string };

/**
 * Who published: the sender's GitHub user ID matched to a Varis user through
 * their linked GitHub identity, then checked against the owner's members.
 */
async function identifyPublisher(delivery: ClaimedDelivery): Promise<Publisher> {
  const admin = adminClient();

  const { data: userId, error } = await admin.rpc("user_id_for_github_account", {
    arg_github_user_id: String(delivery.sender_github_id),
  });
  if (error) throw new Error(`user_id_for_github_account failed: ${error.code}`);
  if (!userId) return { outcome: "unknown_sender", userId: null };

  const { data: isMember, error: memberError } = await admin.rpc("is_member", {
    arg_owner_id: delivery.owner_id,
    arg_user_id: userId as string,
  });
  if (memberError) throw new Error(`is_member failed: ${memberError.code}`);

  return isMember
    ? { outcome: "accepted", userId: userId as string }
    : { outcome: "not_member", userId: userId as string };
}

/** Fails the check run, and emails the member who connected the account. */
async function rejectPush(
  token: string,
  checkRunId: number,
  delivery: ClaimedDelivery,
  reason: "unknown_sender" | "not_member",
): Promise<void> {
  const words = pushRejectionWords({ ...pushDetails(delivery), reason });

  await completeCheckRun(token, delivery.repository_full_name, checkRunId, {
    conclusion: "failure",
    title: words.title,
    summary: words.paragraphs.join("\n\n"),
  });

  await emailConnectingMember(delivery, {
    words,
    badge: "Push not published",
    idempotencyKey: `github-push-rejected-${delivery.id}-${checkRunId}`,
  });
}

/**
 * Queues an email to the member who connected the GitHub account. A missing
 * address is reported, never thrown: the push's outcome is already settled.
 */
async function emailConnectingMember(
  delivery: ClaimedDelivery,
  email: { words: PushWords; badge: string; idempotencyKey: string },
): Promise<void> {
  const to = await userEmail(delivery.connected_by_user_id);
  if (!to) {
    reportError(new Error("No email for the member who connected GitHub"), {
      where: "github_delivery.email",
    });
    return;
  }
  // queueEmail never throws, and reports its own failures.
  await queueEmail(githubPushEmail({
    ...email,
    to,
    repositoryFullName: delivery.repository_full_name,
    ownerName: delivery.owner_name,
  }));
}

function pushDetails(delivery: ClaimedDelivery): PushDetails {
  return {
    senderLogin: delivery.sender_login,
    repositoryFullName: delivery.repository_full_name,
    headSha: delivery.head_sha,
    ownerName: delivery.owner_name,
  };
}

async function userEmail(userId: string): Promise<string | null> {
  const { data, error } = await adminClient()
    .from("users")
    .select("email")
    .eq("id", userId)
    .maybeSingle<{ email: string }>();
  if (error) throw new Error(`users read failed: ${error.code}`);
  return data?.email ?? null;
}

/**
 * Out of tries: fail the check run if there is one, tell the member who
 * connected the account, and give up. Each step is best effort, so one
 * failing never stops the others.
 */
async function giveUp(delivery: ClaimedDelivery): Promise<DeliveryRunResult> {
  const tries = delivery.attempts - 1;
  console.error("[github-delivery] GAVE UP", { deliveryId: delivery.id, tries });
  reportError(new Error(`GitHub delivery ${delivery.id} failed after ${tries} tries`), {
    where: "github_delivery.gave_up",
  });

  const checkRunId = delivery.check_run_id;
  const words = pushFailureWords({ ...pushDetails(delivery), canRerun: checkRunId !== null });

  if (checkRunId !== null) {
    try {
      const token = await installationToken(delivery.installation_id);
      await completeCheckRun(token, delivery.repository_full_name, checkRunId, {
        conclusion: "failure",
        title: words.title,
        summary: words.paragraphs.join("\n\n"),
      });
    } catch (err) {
      reportError(err, { where: "github_delivery.gave_up_check_run" });
    }
  }

  try {
    await emailConnectingMember(delivery, {
      words,
      badge: "Couldn't publish",
      idempotencyKey: `github-push-failed-${delivery.id}-${checkRunId ?? "none"}`,
    });
  } catch (err) {
    reportError(err, { where: "github_delivery.gave_up_email" });
  }

  try {
    await finish(delivery.id, "failed", null, null, `gave up after ${tries} tries`);
  } catch (err) {
    reportError(err, { where: "github_delivery.gave_up_finish" });
  }
  return "gave_up";
}

async function finish(
  deliveryId: string,
  status: "done" | "failed",
  outcome: "accepted" | "unknown_sender" | "not_member" | null,
  publisherUserId: string | null,
  error: string | null,
): Promise<void> {
  const { error: rpcError } = await adminClient().rpc("finish_github_delivery", {
    arg_delivery_id: deliveryId,
    arg_status: status,
    arg_outcome: outcome,
    arg_publisher_user_id: publisherUserId,
    arg_error: error,
  });
  if (rpcError) throw new Error(`finish_github_delivery failed: ${rpcError.code}`);
}
