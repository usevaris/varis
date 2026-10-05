SET local check_function_bodies = off;

REVOKE ALL ON FUNCTION "public"."owner_stripe_customer_id"(text, uuid) FROM "anon";

REVOKE ALL ON FUNCTION "public"."owner_stripe_customer_id"(text, uuid) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."set_owner_stripe_customer_id"(text, uuid, text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."set_owner_stripe_customer_id"(text, uuid, text) FROM "authenticated";

DROP VIEW "public"."balances";

ALTER TABLE "public"."transactions"
  DROP CONSTRAINT "transactions_references_shape";

ALTER TABLE "public"."transactions"
  ADD COLUMN "external_reference" text;

CREATE OR REPLACE FUNCTION private.transactions_guard_update()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path TO 'public', 'pg_temp'
  AS $function$
begin
  if new.id is distinct from old.id
    or new.owner_id is distinct from old.owner_id
    or new.transaction_type is distinct from old.transaction_type
    or new.credits is distinct from old.credits
    or new.gross_credits is distinct from old.gross_credits
    or new.fee_credits is distinct from old.fee_credits
    or new.invocation_id is distinct from old.invocation_id
    or new.parent_transaction_id is distinct from old.parent_transaction_id
    or new.external_reference is distinct from old.external_reference
    or new.created_at is distinct from old.created_at
  then
    raise exception 'transaction_amounts_are_immutable'
      using errcode = '23514',
            detail = 'Only status and its timestamps may change. Correct a transaction with a reversal row.';
  end if;

  -- Forward only. hold -> settled, hold -> failed. Nothing else, ever.
  -- A settled row does not become failed, and neither terminal state moves
  -- again: undoing a settlement is a reversal row, not an edit.
  if old.status <> new.status then
    if not (old.status = 'hold' and new.status in ('settled', 'failed')) then
      raise exception 'invalid_status_transition'
        using errcode = '23514',
              detail = format('%s -> %s is not allowed', old.status, new.status);
    end if;
  end if;

  -- Write-once timestamps. A second settle would otherwise silently move the
  -- clock and break any reconstruction of a past balance.
  if old.held_at is not null and new.held_at is distinct from old.held_at then
    raise exception 'held_at_is_write_once' using errcode = '23514';
  end if;

  if old.completed_at is not null and new.completed_at is distinct from old.completed_at then
    raise exception 'completed_at_is_write_once' using errcode = '23514';
  end if;

  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.credit_topup (
  arg_owner_id           text,
  arg_credits            integer,
  arg_external_reference text
)
  RETURNS TABLE (
    transaction_id text,
    credited       boolean
  )
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'pg_temp'
  AS $function$
declare
  let_transaction_id text;
  let_existing public.transactions;
begin
  if arg_credits is null or arg_credits <= 0 then
    raise exception 'topup_must_be_positive' using errcode = '22023';
  end if;

  if arg_external_reference is null or trim(arg_external_reference) = '' then
    raise exception 'topup_reference_required' using errcode = '22023';
  end if;

  insert into public.transactions (
    owner_id, transaction_type, credits, status, completed_at, external_reference
  )
  values (
    arg_owner_id, 'topup', arg_credits, 'settled', now(), arg_external_reference
  )
  on conflict (external_reference) where external_reference is not null
    do nothing
  returning id into let_transaction_id;

  if let_transaction_id is not null then
    return query select let_transaction_id, true;
    return;
  end if;

  select * into let_existing
  from public.transactions
  where external_reference = arg_external_reference;

  if let_existing.owner_id is distinct from arg_owner_id
    or let_existing.credits is distinct from arg_credits
    or let_existing.transaction_type is distinct from 'topup' then
    raise exception 'topup_reference_conflict'
      using errcode = '23505',
            detail = format(
              '%s is already recorded as %s for %s credits on %s',
              arg_external_reference, let_existing.transaction_type,
              let_existing.credits, let_existing.owner_id
            );
  end if;

  return query select let_existing.id, false;
end;
$function$;

ALTER TABLE "public"."transactions"
  ADD CONSTRAINT "transactions_references_shape" CHECK (
CASE transaction_type
    WHEN 'invocation'::text THEN ((invocation_id IS NOT NULL) AND (parent_transaction_id IS NULL) AND (external_reference IS NULL))
    WHEN 'earning'::text THEN ((invocation_id IS NOT NULL) AND (parent_transaction_id IS NULL) AND (external_reference IS NULL))
    WHEN 'reversal'::text THEN ((parent_transaction_id IS NOT NULL) AND (external_reference IS NULL))
    WHEN 'transfer_in'::text THEN ((parent_transaction_id IS NOT NULL) AND (invocation_id IS NULL) AND (external_reference IS NULL))
    WHEN 'transfer_out'::text THEN ((parent_transaction_id IS NULL) AND (invocation_id IS NULL) AND (external_reference IS NULL))
    WHEN 'topup'::text THEN ((invocation_id IS NULL) AND (parent_transaction_id IS NULL) AND (external_reference IS NOT NULL))
    ELSE ((invocation_id IS NULL) AND (parent_transaction_id IS NULL) AND (external_reference IS NULL))
END);

CREATE VIEW "public"."balances" WITH (security_invoker=true) AS  SELECT o.id AS owner_id,
    COALESCE(sum(t.credits) FILTER (WHERE ((t.status = ANY (ARRAY['hold'::text, 'settled'::text])) AND (t.pool = 'credits'::text))), (0)::bigint) AS available_credits,
    COALESCE(sum(t.credits) FILTER (WHERE ((t.status = 'settled'::text) AND (t.pool = 'credits'::text))), (0)::bigint) AS settled_credits,
    COALESCE(sum(t.credits) FILTER (WHERE ((t.status = ANY (ARRAY['hold'::text, 'settled'::text])) AND (t.pool = 'earnings'::text))), (0)::bigint) AS available_earnings,
    COALESCE(sum(t.credits) FILTER (WHERE ((t.status = 'settled'::text) AND (t.pool = 'earnings'::text))), (0)::bigint) AS settled_earnings,
    COALESCE(sum(t.fee_credits) FILTER (WHERE ((t.status = 'settled'::text) AND (t.transaction_type = 'earning'::text))), (0)::bigint) AS lifetime_fee_credits
   FROM (public.owners o
     LEFT JOIN ( SELECT tx.id,
            tx.owner_id,
            tx.transaction_type,
            tx.credits,
            tx.gross_credits,
            tx.fee_credits,
            tx.status,
            tx.invocation_id,
            tx.parent_transaction_id,
            tx.reversal_reason,
            tx.reversed_by,
            tx.external_reference,
            tx.created_at,
            tx.held_at,
            tx.completed_at,
                CASE
                    WHEN (tx.transaction_type = ANY (ARRAY['topup'::text, 'grant'::text, 'invocation'::text, 'transfer_in'::text])) THEN 'credits'::text
                    WHEN (tx.transaction_type = ANY (ARRAY['earning'::text, 'payout'::text, 'transfer_out'::text])) THEN 'earnings'::text
                    WHEN (tx.transaction_type = 'reversal'::text) THEN
                    CASE
                        WHEN (parent.transaction_type = ANY (ARRAY['topup'::text, 'grant'::text, 'invocation'::text, 'transfer_in'::text])) THEN 'credits'::text
                        ELSE 'earnings'::text
                    END
                    ELSE NULL::text
                END AS pool
           FROM (public.transactions tx
             LEFT JOIN public.transactions parent ON ((parent.id = tx.parent_transaction_id)))) t ON ((t.owner_id = o.id)))
  GROUP BY o.id;

CREATE UNIQUE INDEX transactions_external_reference_idx ON public.transactions USING btree (external_reference)
  WHERE (external_reference IS NOT NULL);

COMMENT ON FUNCTION "public"."credit_topup"(text, integer, text) IS 'Credits a processor payment once, keyed by its reference. Returns the topup row and whether this call created it.';

COMMENT ON VIEW "public"."balances" IS 'Derived balances per owner. Available counts open holds; settled does not. Never cached, never stored.';

REVOKE ALL ON FUNCTION "public"."credit_topup"(text, integer, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."credit_topup"(text, integer, text) TO "postgres", "service_role";

REVOKE ALL ("name") ON TABLE "public"."owners" FROM "authenticated";

GRANT UPDATE ("name") ON TABLE "public"."owners" TO "authenticated";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."balances" TO "anon", "authenticated", "postgres", "service_role";
