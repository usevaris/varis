import "server-only";
import { after } from "next/server";
import { type Email, sendEmail } from "@/lib/email/resend";
import { reportError } from "@/lib/error-reporting";
import { adminClient } from "@/lib/supabase/admin";

// The one way Varis sends email: queue it, then send it from the queue.
//
// HOW AN EMAIL FLOWS
//   1. A caller builds the whole email (from, to, subject, html, text) and
//      calls queueEmail. It lands in the 'emails' pgmq queue
//      (supabase/schemas/public/helpers/email_queue.sql).
//   2. queueEmail also schedules sendQueuedEmails with after(), so the email
//      usually goes out within seconds of the request that queued it.
//   3. pg_cron checks the queue every minute and, when an email is ready to
//      send (private.has_emails_to_send), calls GET /jobs/send-emails, which
//      runs sendQueuedEmails too. That is the retry: whatever step 2 missed,
//      or Resend refused, goes out on a later minute. An empty queue never
//      wakes the app.
//
// RETRIES. Reading an email hides it for VISIBILITY_SECONDS. Sent, it's
// deleted. Not sent, it reappears when the time is up, and the next read
// tries again. An email read more than MAX_ATTEMPTS times is archived
// unsent, the dead-letter pile, and reported to Sentry.
//
// SENT TWICE? Each send carries the message ID as Resend's idempotency key,
// unless the caller gave its own, so a crash between Resend accepting an
// email and the queue deleting it can't mail anyone twice within Resend's
// 24-hour window.

/** How long a read email stays hidden before another read may retry it. */
export const VISIBILITY_SECONDS = 300;

/** Reads before an email is given up on: about 25 minutes of tries. */
export const MAX_ATTEMPTS = 5;

/** Emails sent per call. A cron run every minute clears 50 a minute. */
export const BATCH_SIZE = 50;

export type QueueResult = { ok: true; messageId: number } | { ok: false; error: string };

export type EmailQueueReport = {
  sent: number;
  /** Refused by Resend this time; tried again after VISIBILITY_SECONDS. */
  retrying: number;
  /** Out of tries, moved to the archive. */
  archived: number;
};

type QueuedRow = { msg_id: number; read_ct: number; message: Email };

/**
 * Queues one email, and tries to send it as soon as the current request ends.
 * Never throws: a failure is returned, for the caller to log, because an
 * email is almost never worth failing the request that triggered it.
 */
export async function queueEmail(email: Email): Promise<QueueResult> {
  const { data, error } = await adminClient().rpc("enqueue_email", {
    arg_message: email,
  });

  if (error) {
    // Only the code: the message can quote the address.
    console.error("[email-queue] enqueue failed", { code: error.code });
    reportError(new Error(`enqueue_email failed: ${error.code}`), {
      where: "email_queue.enqueue",
    });
    return { ok: false, error: error.message };
  }

  sendSoon();
  return { ok: true, messageId: data as number };
}

/**
 * Sends one batch from the queue: deletes what goes out, leaves what Resend
 * refused for a later try, and archives what ran out of tries. Safe to run
 * from several places at once: a read hides each email from the others.
 */
export async function sendQueuedEmails(): Promise<EmailQueueReport> {
  const report: EmailQueueReport = { sent: 0, retrying: 0, archived: 0 };
  const admin = adminClient();

  const { data, error } = await admin.rpc("read_queued_emails", {
    arg_visibility_seconds: VISIBILITY_SECONDS,
    arg_limit: BATCH_SIZE,
  });
  if (error) throw new Error(`read_queued_emails failed: ${error.code}`);

  for (const row of (data ?? []) as QueuedRow[]) {
    if (row.read_ct > MAX_ATTEMPTS) {
      await archive(row);
      report.archived++;
      continue;
    }

    const sent = await sendEmail({
      ...row.message,
      idempotencyKey: row.message.idempotencyKey ?? `queued-email-${row.msg_id}`,
    });

    if (!sent.ok) {
      // Left hidden; it reappears after VISIBILITY_SECONDS for another try.
      // A fixed message: Resend's answer can quote the address.
      console.error("[email-queue] send refused, will retry", {
        msgId: row.msg_id,
        attempt: row.read_ct,
      });
      report.retrying++;
      continue;
    }

    const { error: deleteError } = await admin.rpc("delete_queued_email", {
      arg_msg_id: row.msg_id,
    });
    if (deleteError) {
      // Sent, but still queued: the next try is dropped by Resend's
      // idempotency key, so nobody gets it twice.
      reportError(new Error(`delete_queued_email failed: ${deleteError.code}`), {
        where: "email_queue.delete",
      });
    }
    report.sent++;
  }

  return report;
}

async function archive(row: QueuedRow): Promise<void> {
  const { error } = await adminClient().rpc("archive_queued_email", {
    arg_msg_id: row.msg_id,
  });
  console.error("[email-queue] GAVE UP, archived", { msgId: row.msg_id, attempts: row.read_ct - 1 });
  reportError(new Error(`Email ${row.msg_id} archived after ${row.read_ct - 1} attempts`), {
    where: "email_queue.archived",
  });
  if (error) {
    reportError(new Error(`archive_queued_email failed: ${error.code}`), {
      where: "email_queue.archive",
    });
  }
}

/**
 * Sends the queue after the current response, when there is one. Outside a
 * request, such as in a script, after() throws, and the minute cron sends
 * the email instead.
 */
function sendSoon(): void {
  try {
    after(async () => {
      try {
        await sendQueuedEmails();
      } catch (err) {
        reportError(err, { where: "email_queue.send_soon" });
      }
    });
  } catch {
    // No request in scope: the cron will send it.
  }
}
