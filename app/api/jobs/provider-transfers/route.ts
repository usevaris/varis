// GET /api/jobs/provider-transfers
//
// Run monthly by a Vercel cron (vercel.json, on the schedule in
// lib/payments/payout-rules.ts). Vercel sends CRON_SECRET as a bearer token;
// anything else gets 401. Vercel never retries a failed run and may deliver
// one twice, so the run is safe to repeat; to retry by hand, call it with the
// same header.
//
// What it does is in ./_lib/run-provider-transfers.ts.

import { sendEmail } from "@/lib/email/resend";
import { reportError } from "@/lib/error-reporting";
import { paymentAdapter } from "@/lib/payments/stripe";
import { isCron } from "../_lib/is-cron";
import { transferAlertEmail, transferRunNeedsAttention } from "./_lib/alert-email";
import { runProviderTransfers, type TransferRunReport } from "./_lib/run-provider-transfers";

export const maxDuration = 60;

export async function GET(request: Request) {
  if (!isCron(request.headers.get("authorization"))) {
    return new Response("Unauthorized", { status: 401 });
  }

  let report: TransferRunReport;
  try {
    report = await runProviderTransfers(paymentAdapter());
  } catch (err) {
    console.error("[transfers] RUN FAILED", err);
    reportError(err, { where: "transfers.run_failed" });
    return Response.json({ ok: false }, { status: 500 });
  }

  console.info("[transfers] run summary", runSummary(report));
  for (const item of report.failed) console.error("[transfers] TRANSFER REFUSED", item);
  // OUTCOME UNKNOWN is reported by runProviderTransfers. A refused transfer
  // is usually the provider's account, so it gets the email only.
  for (const item of report.errors) console.error("[transfers] OUTCOME UNKNOWN", item);
  if (report.insufficientBalance) {
    console.error("[transfers] BALANCE TOO LOW, NOTHING MOVED", report.insufficientBalance);
    reportError(new Error("Platform balance too low for the monthly transfers"), {
      where: "transfers.balance_too_low",
    });
  }

  const alertTo = process.env.PLATFORM_ALERT_EMAIL;
  let alerted = false;
  if (transferRunNeedsAttention(report)) {
    if (!alertTo) {
      console.error("[transfers] needs attention, but PLATFORM_ALERT_EMAIL is not set");
      reportError(new Error("PLATFORM_ALERT_EMAIL is not set"), {
        where: "transfers.alert_not_sent",
      });
    } else {
      const sent = await sendEmail(transferAlertEmail(report, alertTo));
      alerted = sent.ok;
      if (!sent.ok) {
        console.error("[transfers] alert email failed", sent.error);
        // A fixed message: Resend's answer can quote the address.
        reportError(new Error("Alert email failed"), {
          where: "transfers.alert_not_sent",
        });
      }
    }
  }

  return Response.json({ ok: true, alerted, ...report });
}

/** One structured line: counts and totals, skipped owners grouped by reason. */
export function runSummary(report: TransferRunReport) {
  const skippedByReason: Record<string, number> = {};
  for (const item of report.skipped) {
    skippedByReason[item.reason] = (skippedByReason[item.reason] ?? 0) + 1;
  }
  return {
    period: report.period,
    cutoff: report.cutoff,
    paidCount: report.paid.length,
    paidTotalCents: report.paidTotalCents,
    skippedByReason,
    alreadyDone: report.alreadyDone.length,
    failed: report.failed.length,
    errors: report.errors.length,
    insufficientBalance: report.insufficientBalance,
  };
}
