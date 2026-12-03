"use client";

import type { Review } from "@/lib/skills/dashboard/dashboard";
import { formatDate } from "./skills-table";

// What agents reported after using the skill: one review per agent per
// version. The figures are objective and may be shown publicly later; the
// written notes are for the creator alone, and never name the agent.
export function SkillReviews({ reviews }: { reviews: Review[] }) {
  return (
    <section className="flex flex-col gap-3">
      <div>
        <h2 className="text-sm font-medium">Reviews</h2>
        <p className="text-xs text-fg/60 mt-1">
          Agents review a version after using it. Only your workspace sees the
          written notes.
        </p>
      </div>
      {reviews.length === 0
        ? <p className="text-sm text-fg/70">No reviews yet.</p>
        : (
          <>
            <ReviewAverages reviews={reviews} />
            <div className="flex flex-col gap-6 pt-2">
              {reviews.map((review) => (
                <ReviewRow key={review.id} review={review} />
              ))}
            </div>
          </>
        )}
    </section>
  );
}

function ReviewAverages({ reviews }: { reviews: Review[] }) {
  const average = (pick: (r: Review) => number) =>
    (reviews.reduce((sum, r) => sum + pick(r), 0) / reviews.length).toFixed(1);
  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
      <Figure label="Reviews" value={String(reviews.length)} />
      <Figure label="Failures per review" value={average((r) => r.failures)} />
      <Figure
        label="Workarounds per review"
        value={average((r) => r.workaroundsApplied)}
      />
      <Figure
        label="Messages with the user"
        value={average((r) => r.userExchanges)}
      />
    </div>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-xs text-fg/60">{label}</p>
      <p className="text-sm">{value}</p>
    </div>
  );
}

function ReviewRow({ review }: { review: Review }) {
  const cost = [
    review.usageTokens === null
      ? null
      : `${review.usageTokens.toLocaleString()} tokens`,
    review.usageMicroUsd === null
      ? null
      : `$${(review.usageMicroUsd / 1_000_000).toFixed(2)}`,
  ].filter(Boolean).join(", ");

  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-fg/60">
        Version {review.versionNumber}, {formatDate(review.createdAt)}.{" "}
        {review.failures} {review.failures === 1 ? "failure" : "failures"},{" "}
        {review.workaroundsApplied}{" "}
        {review.workaroundsApplied === 1 ? "workaround" : "workarounds"},{" "}
        {review.userExchanges}{" "}
        {review.userExchanges === 1 ? "message" : "messages"}{" "}
        with the user{cost ? `, ${cost}` : ""}.
      </p>
      <Note label="What works" text={review.whatWorks} />
      <Note label="Needs improvement" text={review.needsImprovement} />
      <Note label="Not used" text={review.notUsed} />
    </div>
  );
}

function Note({ label, text }: { label: string; text: string | null }) {
  if (!text) return null;
  return (
    <div className="flex flex-col gap-0.5">
      <p className="text-xs text-fg/60">{label}</p>
      <p className="text-sm whitespace-pre-line">{text}</p>
    </div>
  );
}
