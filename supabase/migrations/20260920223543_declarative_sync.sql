SET local check_function_bodies = off;

REVOKE ALL ON FUNCTION "public"."update_service"(text, text, text, text, text, text[], jsonb, jsonb, text, integer, text, text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."update_service"(text, text, text, text, text, text[], jsonb, jsonb, text, integer, text, text) FROM "authenticated";

CREATE TABLE "public"."transactions" (
  "owner_id"              text                     NOT NULL,
  "transaction_type"      text                     NOT NULL,
  "credits"               integer                  NOT NULL,
  "gross_credits"         integer,
  "fee_credits"           integer,
  "status"                text                     NOT NULL,
  "invocation_id"         text,
  "parent_transaction_id" text,
  "reversal_reason"       text,
  "reversed_by"           text,
  "created_at"            timestamp with time zone NOT NULL DEFAULT now(),
  "held_at"               timestamp with time zone,
  "completed_at"          timestamp with time zone,
  CONSTRAINT "transactions_credits_non_zero" CHECK ((credits <> 0)),
  CONSTRAINT "transactions_credits_sign" CHECK (
CASE transaction_type
    WHEN 'topup'::text THEN (credits > 0)
    WHEN 'grant'::text THEN (credits > 0)
    WHEN 'earning'::text THEN (credits > 0)
    WHEN 'invocation'::text THEN (credits < 0)
    WHEN 'payout'::text THEN (credits < 0)
    WHEN 'transfer_in'::text THEN (credits > 0)
    WHEN 'transfer_out'::text THEN (credits < 0)
    ELSE true
END),
  CONSTRAINT "transactions_fees_shape" CHECK (
CASE
    WHEN (transaction_type = 'earning'::text) THEN ((gross_credits IS NOT NULL) AND (fee_credits IS
      NOT NULL) AND (gross_credits > 0) AND (fee_credits >= 0) AND (credits = (gross_credits - fee_credits)))
    ELSE ((gross_credits IS NULL) AND (fee_credits IS NULL))
END),
  CONSTRAINT "transactions_references_shape" CHECK (
CASE transaction_type
    WHEN 'invocation'::text THEN ((invocation_id IS NOT NULL) AND (parent_transaction_id IS NULL))
    WHEN 'earning'::text THEN ((invocation_id IS NOT NULL) AND (parent_transaction_id IS NULL))
    WHEN 'reversal'::text THEN (parent_transaction_id IS NOT NULL)
    WHEN 'transfer_in'::text THEN ((parent_transaction_id IS NOT NULL) AND (invocation_id IS NULL))
    WHEN 'transfer_out'::text THEN ((parent_transaction_id IS NULL) AND (invocation_id IS NULL))
    ELSE ((invocation_id IS NULL) AND (parent_transaction_id IS NULL))
END),
  CONSTRAINT "transactions_reversal_reason_shape" CHECK (
CASE
    WHEN (transaction_type = 'reversal'::text) THEN (reversal_reason IS NOT NULL)
    ELSE ((reversal_reason IS NULL) AND (reversed_by IS NULL))
END),
  CONSTRAINT "transactions_status_by_type" CHECK (
CASE transaction_type
    WHEN 'invocation'::text THEN true
    WHEN 'payout'::text THEN true
    ELSE (status = 'settled'::text)
END),
  CONSTRAINT "transactions_status_valid" CHECK ((status = ANY (ARRAY['hold'::text, 'settled'::text, 'failed'::text]))),
  CONSTRAINT "transactions_timestamps_shape" CHECK (
CASE status
    WHEN 'hold'::text THEN ((held_at IS NOT NULL) AND (completed_at IS NULL))
    ELSE (completed_at IS NOT NULL)
END),
  CONSTRAINT "transactions_type_valid"
    CHECK
    ((transaction_type = ANY (ARRAY['topup'::text, 'grant'::text, 'invocation'::text, 'earning'::text, 'payout'::text, 'transfer_out'::text, 'transfer_in'::text,
    'reversal'::text]))),
  "id"                    text                     NOT NULL DEFAULT private.generate_id('txn'::text),
  CONSTRAINT "transactions_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."transactions"
  ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION private.agent_spend_limit_violation (
  arg_agent_id text,
  arg_credits  integer
)
  RETURNS text
  LANGUAGE plpgsql
  STABLE
  SET search_path TO 'public', 'pg_temp'
  AS $function$
declare
  let_agent public.agents;
  let_spent_today bigint;
begin
  select * into let_agent from public.agents where id = arg_agent_id;

  if let_agent.id is null then
    raise exception 'agent_not_found' using errcode = 'P0002';
  end if;

  if let_agent.per_call_credit_limit is not null
    and arg_credits > let_agent.per_call_credit_limit
  then
    return 'per_call_limit_exceeded';
  end if;

  if let_agent.daily_credit_limit is not null then
    -- Counts holds as well as settled spend. Credits promised to a call still
    -- in flight are not available to promise again, and a daily limit that
    -- only counted completed calls could be blown by concurrency alone.
    --
    -- Failed rows drop out, so a day of provider outages does not consume the
    -- agent's budget.
    --
    -- date_trunc uses the database timezone, which is UTC. An owner in Lagos
    -- sees their day roll over at 1am local. Worth stating in the docs rather
    -- than solving.
    select coalesce(-sum(t.credits), 0) into let_spent_today
    from public.transactions as t
    join public.invocations as i on i.id = t.invocation_id
    where t.transaction_type = 'invocation'
      and t.status in ('hold', 'settled')
      and i.agent_id = arg_agent_id
      and t.created_at >= date_trunc('day', now());

    if let_spent_today + arg_credits > let_agent.daily_credit_limit then
      return 'daily_limit_exceeded';
    end if;
  end if;

  return null;
end;
$function$;

CREATE OR REPLACE FUNCTION private.fee_credits (
  arg_gross_credits integer
)
  RETURNS integer
  LANGUAGE sql
  IMMUTABLE
  SET search_path TO 'public', 'pg_temp'
  AS $function$
  select greatest(
    0,
    least(
      arg_gross_credits,
      (arg_gross_credits::bigint * 20 / 100)::integer
    )
  );
$function$;

CREATE OR REPLACE FUNCTION private.insert_reversal (
  arg_transaction_id text,
  arg_reason         text,
  arg_reversed_by    text
)
  RETURNS text
  LANGUAGE plpgsql
  SET search_path TO 'public', 'pg_temp'
  AS $function$
declare
  let_parent public.transactions;
  let_reversal_id text;
begin
  select * into let_parent
  from public.transactions
  where id = arg_transaction_id;

  if let_parent.id is null then
    raise exception 'transaction_not_found' using errcode = 'P0002';
  end if;

  if let_parent.status <> 'settled' then
    raise exception 'only_settled_transactions_reverse'
      using errcode = '23514',
            detail = format('This transaction is %s.', let_parent.status);
  end if;

  if let_parent.transaction_type = 'reversal' then
    raise exception 'cannot_reverse_a_reversal' using errcode = '23514';
  end if;

  -- Opposite sign, same magnitude, same owner, same pool. The pair nets to
  -- zero by plain addition, which is why public.balances needs no reversal
  -- logic of its own.
  --
  -- Fees mirror too, so a reversed earning takes back the platform's share.
  -- Keeping the fee on a refunded call would charge a provider for revenue
  -- they did not keep.
  insert into public.transactions (
    owner_id, transaction_type, credits, gross_credits, fee_credits,
    status, invocation_id, parent_transaction_id,
    reversal_reason, reversed_by, completed_at
  )
  values (
    let_parent.owner_id, 'reversal', -let_parent.credits,
    case when let_parent.gross_credits is null then null else -let_parent.gross_credits end,
    case when let_parent.fee_credits is null then null else -let_parent.fee_credits end,
    'settled', let_parent.invocation_id, let_parent.id,
    arg_reason, arg_reversed_by, now()
  )
  returning id into let_reversal_id;

  return let_reversal_id;
end;
$function$;

CREATE OR REPLACE FUNCTION private.transactions_guard_delete()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path TO 'public', 'pg_temp'
  AS $function$
begin
  raise exception 'transactions_are_append_only'
    using errcode = '23514',
          detail = 'Reverse the transaction instead of deleting it.';
end;
$function$;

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

CREATE OR REPLACE FUNCTION public.check_invocation_allowed (
  arg_agent_id   text,
  arg_service_id text
)
  RETURNS TABLE (
    allowed           boolean,
    reason            text,
    price_credits     integer,
    shortfall_credits integer
  )
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
declare
  let_owner_id text;
  let_price integer;
  let_available bigint;
  let_violation text;
begin
  select a.owner_id into let_owner_id
  from public.agents as a
  where a.id = arg_agent_id;

  if let_owner_id is null then
    raise exception 'agent_not_found' using errcode = 'P0002';
  end if;

  select s.price_credits into let_price
  from public.services as s
  where s.id = arg_service_id;

  if let_price is null then
    raise exception 'service_not_found' using errcode = 'P0002';
  end if;

  -- Free service. Nothing to check, nothing to fund.
  if let_price = 0 then
    return query select true, null::text, 0, 0;
    return;
  end if;

  let_violation := private.agent_spend_limit_violation(arg_agent_id, let_price);
  if let_violation is not null then
    return query select false, let_violation, let_price, 0;
    return;
  end if;

  select b.available_credits into let_available
  from public.balances as b
  where b.owner_id = let_owner_id;

  if coalesce(let_available, 0) < let_price then
    return query select
      false,
      'insufficient_funds',
      let_price,
      (let_price - coalesce(let_available, 0))::integer;
    return;
  end if;

  return query select true, null::text, let_price, 0;
end;
$function$;

CREATE OR REPLACE FUNCTION public.fail_invocation_credits (
  arg_invocation_id text
)
  RETURNS text
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
declare
  let_hold public.transactions;
begin
  select * into let_hold
  from public.transactions
  where invocation_id = arg_invocation_id
    and transaction_type = 'invocation';

  -- Free invocation, or one that never reached the ledger.
  if let_hold.id is null then
    return null;
  end if;

  if let_hold.status = 'failed' then
    return let_hold.id;
  end if;

  if let_hold.status <> 'hold' then
    raise exception 'invocation_already_settled'
      using errcode = '23514',
            detail = 'Use reverse_invocation to undo a settled charge.';
  end if;

  update public.transactions
  set status = 'failed', completed_at = now()
  where id = let_hold.id;

  return let_hold.id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.grant_signup_credits (
  arg_owner_id text,
  arg_user_id  text,
  arg_credits  integer
)
  RETURNS text
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
declare
  let_transaction_id text;
begin
  if arg_credits <= 0 then
    raise exception 'grant_must_be_positive' using errcode = '22023';
  end if;

  perform 1 from public.owners where id = arg_owner_id for update;

  -- Already granted on this owner.
  if exists (
    select 1 from public.transactions
    where owner_id = arg_owner_id and transaction_type = 'grant'
  ) then
    return null;
  end if;

  -- Already granted on another of this user's owners. Checking every owner
  -- they belong to is what makes the limit hold however many they accumulate.
  --
  -- CONFIRM the members table and its columns before applying. If membership
  -- is modelled differently, this is the query to fix.
  if exists (
    select 1
    from public.transactions as t
    join public.members as m on m.owner_id = t.owner_id
    where m.user_id = arg_user_id
      and t.transaction_type = 'grant'
  ) then
    return null;
  end if;

  insert into public.transactions (
    owner_id, transaction_type, credits, status, completed_at
  )
  values (arg_owner_id, 'grant', arg_credits, 'settled', now())
  returning id into let_transaction_id;

  return let_transaction_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.hold_invocation_credits (
  arg_invocation_id text
)
  RETURNS text
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
declare
  let_invocation public.invocations;
  let_available bigint;
  let_credits integer;
  let_violation text;
  let_transaction_id text;
begin
  select * into let_invocation
  from public.invocations
  where id = arg_invocation_id;

  if let_invocation.id is null then
    raise exception 'invocation_not_found' using errcode = 'P0002';
  end if;

  let_credits := let_invocation.price_credits;

  -- Free service. No commitment, no row.
  if let_credits = 0 then
    return null;
  end if;

  -- THE LOCK. Serializes every credit-spending call for this owner.
  --
  -- Without it two concurrent invocations each read a balance that covers
  -- them, neither sees the other's hold, both pass, and the owner goes
  -- negative. Held until the surrounding transaction commits.
  perform 1 from public.owners where id = let_invocation.agent_owner_id for update;

  let_violation := private.agent_spend_limit_violation(
    let_invocation.agent_id, let_credits
  );
  if let_violation is not null then
    raise exception using
      errcode = '22023',
      message = let_violation,
      detail = 'Re-checked under lock after the pre-check passed.';
  end if;

  select available_credits into let_available
  from public.balances
  where owner_id = let_invocation.agent_owner_id;

  if coalesce(let_available, 0) < let_credits then
    raise exception 'insufficient_funds'
      using errcode = '22023',
            detail = (let_credits - coalesce(let_available, 0))::text;
  end if;

  insert into public.transactions (
    owner_id, transaction_type, credits, status, invocation_id, held_at
  )
  values (
    let_invocation.agent_owner_id, 'invocation', -let_credits, 'hold',
    arg_invocation_id, now()
  )
  returning id into let_transaction_id;

  return let_transaction_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.reverse_invocation (
  arg_invocation_id text,
  arg_reason        text,
  arg_reversed_by   text DEFAULT 'system'::text
)
  RETURNS TABLE (
    reversal_id             text,
    reverses_transaction_id text
  )
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
declare
  let_row public.transactions;
  let_reversal_id text;
  let_any boolean := false;
begin
  -- Required, because the first reversal you make in month two is
  -- unexplainable by month three without it.
  if arg_reason is null or length(trim(arg_reason)) = 0 then
    raise exception 'reversal_reason_required' using errcode = '22023';
  end if;

  for let_row in
    select *
    from public.transactions
    where invocation_id = arg_invocation_id
      and transaction_type in ('invocation', 'earning')
      and status = 'settled'
    order by transaction_type
  loop
    -- Locks each affected owner, consumer and provider alike, so a refund
    -- cannot race a concurrent invocation on either side.
    perform 1 from public.owners where id = let_row.owner_id for update;

    let_reversal_id := private.insert_reversal(let_row.id, arg_reason, arg_reversed_by);
    let_any := true;

    reversal_id := let_reversal_id;
    reverses_transaction_id := let_row.id;
    return next;
  end loop;

  if not let_any then
    raise exception 'nothing_to_reverse'
      using errcode = 'P0002',
            detail = 'No settled transactions for this invocation.';
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.settle_invocation (
  arg_invocation_id text
)
  RETURNS TABLE (
    invocation_transaction_id text,
    earning_transaction_id    text
  )
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
declare
  let_hold public.transactions;
  let_provider_owner_id text;
  let_gross integer;
  let_fee integer;
  let_earning_id text;
begin
  select * into let_hold
  from public.transactions
  where invocation_id = arg_invocation_id
    and transaction_type = 'invocation';

  -- Free invocation, or one that never reached the ledger.
  if let_hold.id is null then
    return;
  end if;

  if let_hold.status <> 'hold' then
    raise exception 'invocation_not_held'
      using errcode = '23514',
            detail = format('The charge is already %s.', let_hold.status);
  end if;

  select i.provider_owner_id into let_provider_owner_id
  from public.invocations as i
  where i.id = arg_invocation_id;

  update public.transactions
  set status = 'settled', completed_at = now()
  where id = let_hold.id;

  -- Gross comes off the HOLD, not from services.price_credits. Re-reading the
  -- service would let a price change mid-flight make the consumer's charge and
  -- the provider's earning disagree.
  let_gross := -let_hold.credits;
  let_fee := private.fee_credits(let_gross);

  insert into public.transactions (
    owner_id, transaction_type, credits, gross_credits, fee_credits,
    status, invocation_id, completed_at
  )
  values (
    let_provider_owner_id, 'earning', let_gross - let_fee, let_gross, let_fee,
    'settled', arg_invocation_id, now()
  )
  returning id into let_earning_id;

  return query select let_hold.id, let_earning_id;
end;
$function$;

ALTER TABLE "public"."transactions"
  ADD CONSTRAINT "transactions_invocation_id_fkey" FOREIGN KEY (invocation_id) REFERENCES public.invocations(id) ON DELETE RESTRICT;

ALTER TABLE "public"."transactions"
  ADD CONSTRAINT "transactions_owner_id_fkey" FOREIGN KEY (owner_id) REFERENCES public.owners(id) ON DELETE RESTRICT;

CREATE INDEX transactions_balance_idx ON public.transactions USING btree (owner_id, status) INCLUDE (transaction_type, credits);

CREATE INDEX transactions_invocation_idx ON public.transactions USING btree (invocation_id);

CREATE UNIQUE INDEX transactions_one_per_invocation_idx ON public.transactions USING btree (invocation_id, transaction_type)
  WHERE (transaction_type = ANY (ARRAY['invocation'::text, 'earning'::text]));

CREATE UNIQUE INDEX transactions_one_reversal_idx ON public.transactions USING btree (parent_transaction_id)
  WHERE (transaction_type = 'reversal'::text);

CREATE UNIQUE INDEX transactions_one_transfer_in_idx ON public.transactions USING btree (parent_transaction_id)
  WHERE (transaction_type = 'transfer_in'::text);

CREATE INDEX transactions_open_holds_idx ON public.transactions USING btree (held_at)
  WHERE (status = 'hold'::text);

CREATE INDEX transactions_owner_created_idx ON public.transactions USING btree (owner_id, created_at DESC);

CREATE TRIGGER transactions_guard_delete_trigger
  BEFORE DELETE ON public.transactions
  FOR EACH ROW
  EXECUTE FUNCTION private.transactions_guard_delete();

CREATE TRIGGER transactions_guard_update_trigger
  BEFORE UPDATE ON public.transactions
  FOR EACH ROW
  EXECUTE FUNCTION private.transactions_guard_update();

CREATE POLICY "transactions_select_own" ON "public"."transactions"
  FOR SELECT
  TO "authenticated"
  USING (public.is_member(owner_id));

COMMENT ON COLUMN "public"."transactions"."credits" IS 'Signed amount that moves the balance. NET of fees on an earning. Sum this and nothing else.';

COMMENT ON FUNCTION "private"."agent_spend_limit_violation"(text, integer) IS 'Null when the call is within the agent''s limits, otherwise the violated limit''s code.';

COMMENT ON FUNCTION "private"."fee_credits"(integer) IS 'Fee on a gross amount, floored so the fraction stays with the provider.';

COMMENT ON FUNCTION "private"."insert_reversal"(text, text, text) IS 'One reversal row against one settled row. Private: use public.reverse_invocation, which reverses both sides.';

COMMENT ON FUNCTION "public"."check_invocation_allowed"(text, text) IS 'Cheap unlocked gate before begin_invocation, so an unfundable call writes no rows. Not authoritative: hold_invocation_credits re-checks under lock.';

COMMENT ON FUNCTION "public"."fail_invocation_credits"(text) IS 'Releases a hold for a failed invocation. The row stays, marked failed. No earning is written.';

COMMENT ON FUNCTION "public"."grant_signup_credits"(text, text, integer) IS 'Signup credits, once per human across every owner they belong to. Returns null when already granted.';

COMMENT ON FUNCTION "public"."hold_invocation_credits"(text) IS 'Reserves credits under lock. Null for a free service. Raises insufficient_funds with the shortfall in DETAIL.';

COMMENT ON FUNCTION "public"."reverse_invocation"(text, text, text) IS 'Refunds a settled invocation and claws back the matching earning, together or not at all.';

COMMENT ON FUNCTION "public"."settle_invocation"(text) IS 'Settles the hold and writes the provider earning, net of platform fee, in one statement.';

COMMENT ON TABLE "public"."transactions" IS 'Every credit movement. Append-only in effect: amounts are immutable, status moves forward once, reversals are new rows.';

GRANT EXECUTE ON FUNCTION "private"."agent_spend_limit_violation"(text, integer) TO "postgres";

GRANT EXECUTE ON FUNCTION "private"."fee_credits"(integer) TO "postgres";

GRANT EXECUTE ON FUNCTION "private"."insert_reversal"(text, text, text) TO "postgres";

GRANT EXECUTE ON FUNCTION "private"."transactions_guard_delete"() TO "postgres";

GRANT EXECUTE ON FUNCTION "private"."transactions_guard_update"() TO "postgres";

REVOKE ALL ON FUNCTION "public"."check_invocation_allowed"(text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."check_invocation_allowed"(text, text) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."fail_invocation_credits"(text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."fail_invocation_credits"(text) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."grant_signup_credits"(text, text, integer) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."grant_signup_credits"(text, text, integer) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."hold_invocation_credits"(text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."hold_invocation_credits"(text) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."reverse_invocation"(text, text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."reverse_invocation"(text, text, text) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."settle_invocation"(text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."settle_invocation"(text) TO "postgres", "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."transactions" TO "anon", "authenticated", "postgres", "service_role";

ALTER TABLE "public"."transactions"
  ADD CONSTRAINT "transactions_parent_transaction_id_fkey" FOREIGN KEY (parent_transaction_id) REFERENCES public.transactions(id) ON DELETE RESTRICT;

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

COMMENT ON VIEW "public"."balances" IS 'Derived balances per owner. Available counts open holds; settled does not. Never cached, never stored.';

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."balances" TO "anon", "authenticated", "postgres", "service_role";
