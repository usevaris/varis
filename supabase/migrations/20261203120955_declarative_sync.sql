SET local check_function_bodies = off;

CREATE OR REPLACE FUNCTION public.skill_price_change_recipients (
  arg_skill_id     text,
  arg_from_credits integer,
  arg_to_credits   integer
)
  RETURNS TABLE (
    user_id             uuid,
    email               text,
    first_name          text,
    workspace_name      text,
    handle              text,
    agent_names         text[],
    from_charge_credits integer,
    to_charge_credits   integer,
    changed_at          timestamp with time zone
  )
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
  select
    u.id,
    u.email,
    u.first_name,
    buyer.name,
    coalesce(seller.slug || '/' || s.name, s.name),
    array_agg(a.name order by a.name),
    arg_from_credits + private.buyer_fee_credits(arg_from_credits),
    arg_to_credits + private.buyer_fee_credits(arg_to_credits),
    coalesce(s.price_changed_at, now())
  from public.skills as s
  join public.owners as seller on seller.id = s.owner_id
  join public.skill_installs as si on si.skill_id = s.id and si.closed_at is null
  join public.agents as a on a.id = si.agent_id and a.revoked_at is null and a.owner_id <> s.owner_id
  join public.owners as buyer on buyer.id = a.owner_id
  join public.users as u on u.id = a.created_by_user_id
  where s.id = arg_skill_id
  group by u.id, u.email, u.first_name, buyer.name, seller.slug, s.name, s.price_changed_at;
$function$;

COMMENT ON FUNCTION "public"."skill_price_change_recipients"(text, integer, integer) IS 'Each person whose agents have a skill whose price changed, with those agents and the old and new charges.';

REVOKE ALL ON FUNCTION "public"."skill_price_change_recipients"(text, integer, integer) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."skill_price_change_recipients"(text, integer, integer) TO "postgres", "service_role";
