SET local check_function_bodies = off;

DROP FUNCTION "private"."insert_reversal"(text, text, text);

CREATE OR REPLACE FUNCTION private.insert_reversal (
  arg_transaction_id text,
  arg_reason         text,
  arg_reversed_by    text,
  arg_credits        integer DEFAULT NULL::integer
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

  -- A partial amount is signed like the reversal it makes, and no larger
  -- than the row it reverses.
  if arg_credits is not null and (
    let_parent.gross_credits is not null
    or sign(arg_credits) <> -sign(let_parent.credits)
    or abs(arg_credits) > abs(let_parent.credits)
  ) then
    raise exception 'invalid_partial_reversal'
      using errcode = '22023',
            detail = format('%s credits against %s on %s.',
              arg_credits, let_parent.credits, let_parent.id);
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
    let_parent.owner_id, 'reversal', coalesce(arg_credits, -let_parent.credits),
    case when let_parent.gross_credits is null then null else -let_parent.gross_credits end,
    case when let_parent.fee_credits is null then null else -let_parent.fee_credits end,
    'settled', let_parent.invocation_id, let_parent.id,
    arg_reason, arg_reversed_by, now()
  )
  returning id into let_reversal_id;

  return let_reversal_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.reverse_payout (
  arg_transfer_id      text,
  arg_reversed_credits integer,
  arg_reason           text
)
  RETURNS TABLE (
    reversal_id      text,
    reversed_credits integer,
    created          boolean
  )
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
declare
  let_payout public.transactions;
  let_existing public.transactions;
begin
  if arg_transfer_id is null or arg_transfer_id !~ '^tr_[0-9A-Za-z]+$' then
    raise exception 'invalid_transfer_id' using errcode = '22023';
  end if;

  if arg_reversed_credits is null or arg_reversed_credits <= 0 then
    raise exception 'reversed_credits_must_be_positive' using errcode = '22023';
  end if;

  select * into let_payout
  from public.transactions as t
  where t.external_reference = arg_transfer_id
    and t.transaction_type = 'payout';

  if let_payout.id is null then
    return;
  end if;

  perform 1 from public.owners as o where o.id = let_payout.owner_id for update;

  select * into let_existing
  from public.transactions as t
  where t.parent_transaction_id = let_payout.id
    and t.transaction_type = 'reversal';

  if let_existing.id is not null then
    return query select let_existing.id, let_existing.credits, false;
    return;
  end if;

  return query select
    private.insert_reversal(let_payout.id, arg_reason, 'stripe', arg_reversed_credits),
    arg_reversed_credits,
    true;
end;
$function$;

COMMENT ON FUNCTION "private"."insert_reversal"(text, text, text, integer) IS 'One reversal row against one settled row. Private: use public.reverse_invocation, which reverses both sides.';

GRANT EXECUTE ON FUNCTION "private"."insert_reversal"(text, text, text, integer) TO "postgres";

REVOKE ALL ON FUNCTION "public"."reverse_payout"(text, integer, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."reverse_payout"(text, integer, text) TO "postgres", "service_role";
