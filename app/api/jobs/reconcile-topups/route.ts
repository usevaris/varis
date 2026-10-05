// GET /api/jobs/reconcile-topups
//
// Run daily by a Vercel cron (vercel.json). Vercel sends CRON_SECRET as a
// bearer token; anything else gets 401. Vercel never retries a failed run,
// and may occasionally deliver one twice, so the work is idempotent and looks
// back two days.
//
// What it checks is in ./_lib/reconcile-top-ups.ts.

import { timingSafeEqual } from "node:crypto";
import { sendEmail } from "@/lib/email/resend";
import { paymentAdapter } from "@/lib/payments/stripe";
import { needsAttention, reconciliationAlertEmail } from "./_lib/alert-email";
import { reconcileTopUps } from "./_lib/reconcile-top-ups";

export const maxDuration = 60;

export async function GET(request: Request) {
  if (!isCron(request.headers.get("authorization"))) {
    return new Response("Unauthorized", { status: 401 });
  }

  let report;
  try {
    report = await reconcileTopUps(paymentAdapter());
  } catch (err) {
    console.error("[reconcile] RUN FAILED", err);
    return Response.json({ ok: false }, { status: 500 });
  }

  const alertTo = process.env.PLATFORM_ALERT_EMAIL;
  let alerted = false;
  if (needsAttention(report)) {
    if (!alertTo) {
      console.error("[reconcile] needs attention, but PLATFORM_ALERT_EMAIL is not set");
    } else {
      const day = new Date().toISOString().slice(0, 10);
      const sent = await sendEmail(reconciliationAlertEmail(report, alertTo, day));
      alerted = sent.ok;
      if (!sent.ok) console.error("[reconcile] alert email failed", sent.error);
    }
  }

  return Response.json({ ok: true, alerted, ...report });
}

function isCron(authorization: string | null): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || !authorization) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(authorization);
  return expected.length === given.length && timingSafeEqual(expected, given);
}
