ALTER TABLE "public"."transactions"
  DROP CONSTRAINT "transactions_fees_shape";

ALTER TABLE "public"."transactions"
  ADD CONSTRAINT "transactions_fees_shape" CHECK (
CASE
    WHEN (transaction_type = 'earning'::text) THEN ((gross_credits IS NOT NULL) AND (fee_credits IS
      NOT NULL) AND (gross_credits > 0) AND (fee_credits >= 0) AND (credits = (gross_credits - fee_credits)))
    WHEN (transaction_type = 'reversal'::text) THEN
      (((gross_credits IS NULL) AND (fee_credits IS NULL)) OR ((gross_credits < 0) AND (fee_credits <= 0) AND (credits = (gross_credits - fee_credits))))
    ELSE ((gross_credits IS NULL) AND (fee_credits IS NULL))
END);
