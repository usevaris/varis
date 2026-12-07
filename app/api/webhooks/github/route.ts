// POST /api/webhooks/github, public as api.usevaris.com/webhooks/github
//
// Where the GitHub publishing app reports what happens in the repositories
// creators connected. Three events matter:
//
//   push                     a commit landed. On the default branch of a
//                            connected installation, it's recorded and
//                            processed: lib/github/deliveries.ts.
//   installation             the app was uninstalled, suspended, or
//                            unsuspended. Recorded on the installation;
//                            pushes stop or resume.
//   installation_repositories repositories were added or removed. Nothing to
//                            do yet: a push from a repository the app can no
//                            longer read never arrives.
//   check_run                rerequested: someone clicked Re-run on a Varis
//                            check. The push behind it is processed again.
//
// Anything else, including GitHub's ping when the app is registered, gets 200
// and changes nothing.
//
// GitHub signs every delivery with the webhook secret
// (X-Hub-Signature-256). The body is read as text and checked before it's
// parsed; an unsigned or tampered request gets 401.
//
// GitHub waits 10 seconds and never retries a failed delivery itself. So a
// push is only recorded here; the 202 goes back at once, and the work runs in
// after(). If that run dies, retry-github-deliveries finishes it. A 500 means
// the push couldn't even be recorded, and only a manual redelivery from the
// app's settings recovers it, so it's reported to Sentry.

import { after } from "next/server";
import { reportError } from "@/lib/error-reporting";
import { githubAppSetting } from "@/lib/github/config";
import { processGithubDelivery, rerunGithubDelivery } from "@/lib/github/deliveries";
import {
  isValidWebhookSignature,
  readCheckRunRerun,
  readInstallationEvent,
  readPushEvent,
} from "@/lib/github/webhook";
import { adminClient } from "@/lib/supabase/admin";

export const maxDuration = 60;

export async function POST(request: Request) {
  const rawBody = await request.text();
  const signature = request.headers.get("x-hub-signature-256");
  if (!isValidWebhookSignature(rawBody, signature, githubAppSetting("webhookSecret"))) {
    console.warn("[github] webhook rejected: bad signature");
    return Response.json({ error: "Invalid signature" }, { status: 401 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const event = request.headers.get("x-github-event");
  const deliveryId = request.headers.get("x-github-delivery");

  if (event === "push") return receivePush(payload, deliveryId);
  if (event === "installation") return receiveInstallation(payload);
  if (event === "check_run") return receiveCheckRun(payload);
  return Response.json({ received: true, outcome: "ignored" });
}

async function receivePush(payload: unknown, deliveryId: string | null): Promise<Response> {
  if (!deliveryId) return Response.json({ error: "Missing delivery ID" }, { status: 400 });

  const read = readPushEvent(payload);
  if (read.kind === "ignore") {
    return Response.json({ received: true, outcome: read.reason });
  }

  const { push } = read;
  const { data, error } = await adminClient().rpc("record_github_delivery", {
    arg_delivery_id: deliveryId,
    arg_installation_id: push.installationId,
    arg_repository_id: push.repositoryId,
    arg_repository_full_name: push.repositoryFullName,
    arg_head_sha: push.headSha,
    arg_ref: push.ref,
    arg_sender_github_id: push.senderGithubId,
    arg_sender_login: push.senderLogin,
  });
  if (error) {
    console.error("[github] push not recorded", { deliveryId, code: error.code });
    reportError(new Error(`record_github_delivery failed: ${error.code}`), {
      where: "github_webhook.record",
    });
    return Response.json({ error: "Could not record" }, { status: 500 });
  }

  if (data !== "recorded") {
    // duplicate or not_connected.
    return Response.json({ received: true, outcome: data });
  }

  // processGithubDelivery never throws.
  after(() => processGithubDelivery(deliveryId).then(() => undefined));
  return Response.json({ received: true, outcome: "recorded" }, { status: 202 });
}

async function receiveInstallation(payload: unknown): Promise<Response> {
  const change = readInstallationEvent(payload);
  if (!change) return Response.json({ received: true, outcome: "ignored" });

  const { data, error } = await adminClient().rpc("record_github_installation_event", {
    arg_installation_id: change.installationId,
    arg_action: change.action,
  });
  if (error) {
    reportError(new Error(`record_github_installation_event failed: ${error.code}`), {
      where: "github_webhook.installation",
    });
    return Response.json({ error: "Could not record" }, { status: 500 });
  }

  if (data) console.info("[github] installation", change);
  return Response.json({ received: true, outcome: data ? "recorded" : "not_connected" });
}

async function receiveCheckRun(payload: unknown): Promise<Response> {
  const rerun = readCheckRunRerun(payload);
  if (!rerun) return Response.json({ received: true, outcome: "ignored" });

  let deliveryId: string | null;
  try {
    deliveryId = await rerunGithubDelivery(rerun.checkRunId, rerun.installationId);
  } catch (err) {
    reportError(err, { where: "github_webhook.rerun" });
    return Response.json({ error: "Could not record" }, { status: 500 });
  }
  if (!deliveryId) return Response.json({ received: true, outcome: "nothing_to_rerun" });

  // processGithubDelivery never throws.
  after(() => processGithubDelivery(deliveryId).then(() => undefined));
  return Response.json({ received: true, outcome: "rerun" }, { status: 202 });
}
