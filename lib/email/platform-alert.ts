import type { Email } from "@/lib/email/resend";
import { queueEmail } from "@/lib/email/queue";
import { reportError } from "@/lib/error-reporting";

/**
 * Queues an alert to PLATFORM_ALERT_EMAIL, the address that hears when a job
 * needs a human. Returns whether it was queued.
 *
 * `build` makes the email for the address, so a caller never handles the
 * address itself. `where` labels the log line and the Sentry event, such as
 * "transfers".
 *
 * An unset address is a configuration error, reported to Sentry, never a
 * crash: the job's real work has already happened.
 */
export async function queuePlatformAlert(
  build: (to: string) => Email,
  where: string,
): Promise<boolean> {
  const to = process.env.PLATFORM_ALERT_EMAIL;
  if (!to) {
    console.error(`[${where}] needs attention, but PLATFORM_ALERT_EMAIL is not set`);
    reportError(new Error("PLATFORM_ALERT_EMAIL is not set"), {
      where: `${where}.alert_not_sent`,
    });
    return false;
  }

  const queued = await queueEmail(build(to));
  if (!queued.ok) {
    // A fixed message: the error can quote the address.
    console.error(`[${where}] alert email not queued`);
    reportError(new Error("Alert email not queued"), { where: `${where}.alert_not_sent` });
  }
  return queued.ok;
}
