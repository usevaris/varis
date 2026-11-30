// GET /api/jobs/send-emails, public as api.usevaris.com/jobs/send-emails
//
// Run by pg_cron (supabase/schemas/public/configs/002_cron_jobs.sql), which
// checks the queue every minute and calls this only when an email is ready to
// send, through private.call_job, which sends CRON_SECRET as a bearer token;
// anything else gets 401. Sends one batch from the email queue: the retry for
// whatever queueEmail's own immediate send missed or Resend refused. How the
// queue works is in lib/email/queue.ts.
//
// The route answers 202 at once and sends after the response
// (../_lib/accept-job.ts). A quiet minute logs nothing.

import { sendQueuedEmails } from "@/lib/email/queue";
import { acceptJob } from "../_lib/accept-job";
import { isCron } from "../_lib/is-cron";

export const maxDuration = 60;

export async function GET(request: Request) {
  if (!isCron(request.headers.get("authorization"))) {
    return new Response("Unauthorized", { status: 401 });
  }

  return acceptJob("send-emails", async () => {
    const report = await sendQueuedEmails();
    if (report.sent + report.retrying + report.archived > 0) {
      console.info("[send-emails] batch", report);
    }
  });
}
