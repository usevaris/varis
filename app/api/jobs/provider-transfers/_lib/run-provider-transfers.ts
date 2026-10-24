// The monthly transfer of provider earnings (Phase T).
//
//   1. Fix the run's moment once. The cutoff (PAYOUT_HOLD_DAYS back) and the
//      period (this month) both come from it, so every owner is judged by
//      the same clock.
//   2. Find payouts still held from a crashed run, and every owner with
//      transferable earnings. Sort each owner into eligible, or skipped with
//      a stated reason.
//   3. Check the platform's available Stripe balance covers everything about
//      to move. If not, move nothing and say so.
//   4. For each payout: record it on hold (persisted before Stripe is
//      called), transfer, then settle or fail it.
//
// SAFE TO RERUN. record_payout returns the month's existing payout instead of
// writing a second; a held one is retried with the same idempotency key, and
// createTransfer finds an earlier transfer by its group even after Stripe
// forgets the key. A settled or failed payout is never touched again. One
// owner's error never stops the others: their payout stays held for the
// next run.

import { adminClient } from "@/lib/supabase/admin";
import { reportError } from "@/lib/error-reporting";
import type { PaymentAdapter } from "@/lib/payments/adapter";
import { CREDITS_PER_CENT } from "@/lib/money";
import { isPayoutCountry } from "@/lib/payments/payout-countries";
import {
  PAYOUT_FEE_FLAT_CREDITS,
  PAYOUT_FEE_PERCENT,
  PAYOUT_MINIMUM_CREDITS,
  payoutCutoff,
  payoutPeriod,
} from "@/lib/payments/payout-rules";

export type SkipReason =
  | "no_account"
  | "not_verified"
  | "unsupported_region"
  | "below_minimum";

export type TransferRunReport = {
  runStartedAt: string;
  cutoff: string;
  period: string;
  /** Payouts this run settled. */
  paid: { ownerId: string; payoutId: string; transferId: string; amountCents: number }[];
  paidTotalCents: number;
  /** Owners not paid this run, and why. Their earnings stay put. */
  skipped: { ownerId: string; reason: SkipReason; transferableCents: number }[];
  /** This month's payout already settled or failed in an earlier run. */
  alreadyDone: { ownerId: string; payoutId: string; status: "settled" | "failed" }[];
  /** Stripe refused the transfer; the payout is failed and rolls over. */
  failed: { ownerId: string; payoutId: string; reason: string }[];
  /** Unknown outcome; the payout stays held for the next run. */
  errors: { ownerId: string; payoutId: string | null; message: string }[];
  /** Set when the balance could not cover the run, so nothing moved. */
  insufficientBalance: { availableCents: number; requiredCents: number } | null;
};

type Candidate = {
  owner_id: string;
  transferable_credits: number;
  stripe_account_id: string | null;
  payouts_status: string;
  payout_country: string | null;
};

type HeldPayout = {
  payout_id: string;
  owner_id: string;
  payout_credits: number;
  payout_key: string;
  payout_period: string;
  stripe_account_id: string | null;
};

type RecordedPayout = {
  payout_id: string;
  payout_credits: number;
  payout_status: "hold" | "settled" | "failed";
  transfer_id: string | null;
  payout_key: string;
  created: boolean;
};

/** A payout to transfer: held from a crash, or about to be recorded. */
type Work =
  | { kind: "held"; ownerId: string; accountId: string | null; payout: HeldPayout }
  | { kind: "new"; ownerId: string; accountId: string; credits: number };

export async function runProviderTransfers(
  adapter: PaymentAdapter,
  runStartedAt: Date = new Date(),
): Promise<TransferRunReport> {
  const admin = adminClient();
  const cutoff = payoutCutoff(runStartedAt);
  const period = payoutPeriod(runStartedAt);

  const report: TransferRunReport = {
    runStartedAt: runStartedAt.toISOString(),
    cutoff: cutoff.toISOString(),
    period,
    paid: [],
    paidTotalCents: 0,
    skipped: [],
    alreadyDone: [],
    failed: [],
    errors: [],
    insufficientBalance: null,
  };

  // 2. Who to pay ----------------------------------------------------------

  const [heldResult, candidateResult] = await Promise.all([
    admin.rpc("held_payouts"),
    admin.rpc("transferable_earnings", { arg_cutoff: cutoff.toISOString() }),
  ]);
  if (heldResult.error) throw heldResult.error;
  if (candidateResult.error) throw candidateResult.error;
  const held = (heldResult.data ?? []) as HeldPayout[];
  const candidates = (candidateResult.data ?? []) as Candidate[];

  const work: Work[] = held.map((payout) => ({
    kind: "held",
    ownerId: payout.owner_id,
    accountId: payout.stripe_account_id,
    payout,
  }));

  for (const candidate of candidates) {
    const reason = skipReason(candidate);
    if (reason) {
      report.skipped.push({
        ownerId: candidate.owner_id,
        reason,
        transferableCents: candidate.transferable_credits / CREDITS_PER_CENT,
      });
      continue;
    }
    work.push({
      kind: "new",
      ownerId: candidate.owner_id,
      accountId: candidate.stripe_account_id!,
      credits: candidate.transferable_credits,
    });
  }

  // 3. Can the platform cover it? ------------------------------------------
  //
  // A held payout counts its transfer; a new one counts its gross, because
  // record_payout hasn't sized its fee yet. That overstates by the fees,
  // which errs towards moving nothing rather than running short.

  const requiredCents = work.reduce(
    (sum, w) =>
      sum + (w.kind === "held" ? w.payout.payout_credits : w.credits) / CREDITS_PER_CENT,
    0,
  );
  if (requiredCents > 0) {
    const availableCents = await adapter.platformAvailableBalanceCents();
    if (availableCents < requiredCents) {
      report.insufficientBalance = { availableCents, requiredCents };
      return report;
    }
  }

  // 4. Record, transfer, settle or fail ------------------------------------

  for (const item of work) {
    try {
      if (item.kind === "held") {
        await transferAndFinish(adapter, report, {
          ownerId: item.ownerId,
          accountId: item.accountId,
          payoutId: item.payout.payout_id,
          credits: item.payout.payout_credits,
          key: item.payout.payout_key,
        });
        continue;
      }

      const { data, error } = await admin.rpc("record_payout", {
        arg_owner_id: item.ownerId,
        arg_period: period,
        arg_cutoff: cutoff.toISOString(),
        arg_minimum_credits: PAYOUT_MINIMUM_CREDITS,
        arg_fee_flat_credits: PAYOUT_FEE_FLAT_CREDITS,
        arg_fee_percent: PAYOUT_FEE_PERCENT,
      });
      if (error) throw error;
      const recorded = (data as RecordedPayout[] | null)?.[0];

      // Below the minimum by record_payout's own count: a reversal landed
      // between the two reads.
      if (!recorded) {
        report.skipped.push({
          ownerId: item.ownerId,
          reason: "below_minimum",
          transferableCents: item.credits / CREDITS_PER_CENT,
        });
        continue;
      }

      if (recorded.payout_status !== "hold") {
        report.alreadyDone.push({
          ownerId: item.ownerId,
          payoutId: recorded.payout_id,
          status: recorded.payout_status,
        });
        continue;
      }

      // Also listed as held, if it was held when the run began. Retried once.
      if (work.some((w) => w.kind === "held" && w.payout.payout_id === recorded.payout_id)) {
        continue;
      }

      await transferAndFinish(adapter, report, {
        ownerId: item.ownerId,
        accountId: item.accountId,
        payoutId: recorded.payout_id,
        credits: recorded.payout_credits,
        key: recorded.payout_key,
      });
    } catch (err) {
      // A ledger RPC failed, or Stripe timed out and the transfer may or may
      // not have moved money. Reported here, where the stack still is.
      reportError(err, {
        where: "transfers.outcome_unknown",
        ownerId: item.ownerId,
      });
      report.errors.push({
        ownerId: item.ownerId,
        payoutId: item.kind === "held" ? item.payout.payout_id : null,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  report.paidTotalCents = report.paid.reduce((sum, p) => sum + p.amountCents, 0);
  return report;
}

/** Why an owner with transferable earnings isn't paid, or null if they are. */
export function skipReason(candidate: Candidate): SkipReason | null {
  if (!candidate.stripe_account_id) return "no_account";
  if (candidate.payouts_status !== "verified") return "not_verified";
  // A null country is an account Stripe hasn't reported one for yet.
  if (!candidate.payout_country || !isPayoutCountry(candidate.payout_country)) {
    return "unsupported_region";
  }
  if (candidate.transferable_credits < PAYOUT_MINIMUM_CREDITS) return "below_minimum";
  return null;
}

/** Transfers one held payout, then settles or fails it. Throws if unsure. */
async function transferAndFinish(
  adapter: PaymentAdapter,
  report: TransferRunReport,
  payout: {
    ownerId: string;
    accountId: string | null;
    payoutId: string;
    credits: number;
    key: string;
  },
): Promise<void> {
  const admin = adminClient();

  // A held payout's account can't vanish (accounts are write-once), but a
  // missing one must never reach Stripe as an empty destination.
  if (!payout.accountId) {
    throw new Error(`${payout.payoutId} has no connected account`);
  }

  // Whole cents by construction: record_payout rounds the transfer down to
  // them, leaving any remainder in earnings. A row that isn't means a bug.
  if (payout.credits % CREDITS_PER_CENT !== 0) {
    throw new Error(`${payout.payoutId} is ${payout.credits} credits, not whole cents`);
  }
  const amountCents = payout.credits / CREDITS_PER_CENT;

  const result = await adapter.createTransfer({
    accountId: payout.accountId,
    amountCents,
    idempotencyKey: payout.key,
    ownerId: payout.ownerId,
  });

  if (result.status === "transferred") {
    const { error } = await admin.rpc("settle_payout", {
      arg_payout_id: payout.payoutId,
      arg_transfer_id: result.transferId,
    });
    if (error) throw error;
    report.paid.push({
      ownerId: payout.ownerId,
      payoutId: payout.payoutId,
      transferId: result.transferId,
      amountCents,
    });
    return;
  }

  const { error } = await admin.rpc("fail_payout", {
    arg_payout_id: payout.payoutId,
    arg_reason: result.reason,
  });
  if (error) throw error;
  report.failed.push({
    ownerId: payout.ownerId,
    payoutId: payout.payoutId,
    reason: result.reason,
  });
}
