// GET /api/jobs/reconcile-topups, public as api.usevaris.com/jobs/reconcile-topups
//
// Run daily by pg_cron (supabase/schemas/public/configs/002_cron_jobs.sql),
// through private.call_job, which sends CRON_SECRET as a bearer token;
// anything else gets 401. Nothing retries a failed run, and a run may arrive
// twice, so the work is idempotent and looks back two days.
//
// The route answers 202 at once and runs the job after the response
// (../_lib/accept-job.ts). What it checks is in ./_lib/reconcile-top-ups.ts.

import { acceptJob } from "../_lib/accept-job";
import { isCron } from "../_lib/is-cron";
import { runReconcileJob } from "./_lib/reconcile-job";

export const maxDuration = 60;

export async function GET(request: Request) {
  if (!isCron(request.headers.get("authorization"))) {
    return new Response("Unauthorized", { status: 401 });
  }

  return acceptJob("reconcile", async () => {
    await runReconcileJob();
  });
}
