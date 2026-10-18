SET local check_function_bodies = off;

DROP FUNCTION "public"."owner_payout_account"(text, uuid);

CREATE OR REPLACE FUNCTION public.owner_payout_account (
  arg_owner_id text,
  arg_user_id  uuid,
  arg_cutoff   timestamp with time zone
)
  RETURNS TABLE (
    stripe_account_id    text,
    payouts_status       text,
    transferable_credits bigint,
    last_payout_credits  bigint,
    last_payout_status   text,
    last_payout_at       timestamp with time zone
  )
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
begin
  if not public.is_member(arg_owner_id, arg_user_id) then
    raise exception 'user % is not a member of owner %', arg_user_id, arg_owner_id
      using errcode = '42501';
  end if;

  if arg_cutoff is null then
    raise exception 'payout_cutoff_required' using errcode = '22023';
  end if;

  return query
    select
      c.stripe_account_id,
      coalesce(c.payouts_status, 'not_started'),
      coalesce(
        (select tc.credits
          from private.transferable_credits(arg_cutoff, arg_owner_id) as tc),
        0
      )::bigint,
      -p.credits::bigint,
      p.status,
      coalesce(p.completed_at, p.created_at)
    from public.owners as o
    left join private.owner_configs as c on c.owner_id = o.id
    left join lateral (
      select t.credits, t.status, t.completed_at, t.created_at
      from public.transactions as t
      where t.owner_id = o.id
        and t.transaction_type = 'payout'
      order by t.payout_period desc, t.created_at desc
      limit 1
    ) as p on true
    where o.id = arg_owner_id;
end;
$function$;

REVOKE ALL ON FUNCTION "public"."owner_payout_account"(text, uuid, timestamp WITH time zone) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."owner_payout_account"(text, uuid, timestamp WITH time zone) TO "postgres", "service_role";
