// GET /api/jobs/retry-github-deliveries, public as
// api.usevaris.com/jobs/retry-github-deliveries
//
// Run by pg_cron (supabase/schemas/public/configs/002_cron_jobs.sql), which
// checks every minute and calls this only when a GitHub push is due for a
// retry, through private.call_job, which sends CRON_SECRET as a bearer token;
// anything else gets 401. Processes the pushes the webhook's own run didn't
// finish: GitHub never redelivers on its own. How a push is processed is in
// lib/github/deliveries.ts.
//
// The route answers 202 at once and works after the response
// (../_lib/accept-job.ts).

import { retryGithubDeliveries } from "@/lib/github/deliveries";
import { acceptJob } from "../_lib/accept-job";
import { isCron } from "../_lib/is-cron";

export const maxDuration = 60;

export async function GET(request: Request) {
  if (!isCron(request.headers.get("authorization"))) {
    return new Response("Unauthorized", { status: 401 });
  }

  return acceptJob("retry-github-deliveries", async () => {
    const report = await retryGithubDeliveries();
    console.info("[retry-github-deliveries] batch", report);
  });
}
