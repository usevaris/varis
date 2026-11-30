import { after } from "next/server";
import { reportError } from "@/lib/error-reporting";

/**
 * Answers a scheduled job's call at once and runs the job after the response.
 *
 * pg_cron starts every job through private.call_job, which waits 10 seconds
 * for an answer and then gives up. A job such as the monthly transfers runs
 * longer than that, so the route accepts the call with 202 and does the work
 * in after(), which Next.js keeps running for the route's maxDuration.
 *
 * The job's outcome goes to the logs and, on a crash, to Sentry, never to the
 * response: nobody waits for it. To run a job by hand, call its route with
 * CRON_SECRET as a bearer token and read the logs.
 *
 * `name` labels the log lines and the Sentry event, such as "transfers".
 */
export function acceptJob(name: string, work: () => Promise<void>): Response {
  after(async () => {
    try {
      await work();
    } catch (err) {
      console.error(`[${name}] RUN FAILED`, err);
      reportError(err, { where: `${name}.run_failed` });
    }
  });

  return Response.json({ ok: true, accepted: true }, { status: 202 });
}
