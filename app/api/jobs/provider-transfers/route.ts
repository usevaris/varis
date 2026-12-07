// GET /api/jobs/provider-transfers, public as api.usevaris.com/jobs/provider-transfers
//
// Run monthly by pg_cron (supabase/schemas/public/configs/002_cron_jobs.sql,
// on the schedule in lib/payments/payout-rules.ts), through
// private.call_job, which sends CRON_SECRET as a bearer token; anything else
// gets 401. Nothing retries a failed run and a run may arrive twice, so the
// run is safe to repeat; to retry by hand, call it with the same header.
//
// The route answers 202 at once and runs the job after the response
// (../_lib/accept-job.ts). What the job does is in ./_lib/transfer-job.ts.

import { acceptJob } from "../_lib/accept-job";
import { isCron } from "../_lib/is-cron";
import { runTransferJob } from "./_lib/transfer-job";

export const maxDuration = 60;

export async function GET(request: Request) {
  if (!isCron(request.headers.get("authorization"))) {
    return new Response("Unauthorized", { status: 401 });
  }

  return acceptJob("transfers", async () => {
    await runTransferJob();
  });
}
