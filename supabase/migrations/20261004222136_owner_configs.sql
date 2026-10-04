SET local check_function_bodies = off;

CREATE TABLE "private"."owner_configs" (
  "owner_id"           text                     NOT NULL,
  "stripe_customer_id" text,
  "created_at"         timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "owner_configs_pkey" PRIMARY KEY (owner_id),
  CONSTRAINT "owner_configs_stripe_customer_id_format" CHECK ((stripe_customer_id ~ '^cus_[0-9A-Za-z]+$'::text)),
  CONSTRAINT "owner_configs_stripe_customer_id_unique" UNIQUE (stripe_customer_id)
);

ALTER TABLE "private"."owner_configs"
  ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.owner_stripe_customer_id (
  arg_owner_id text,
  arg_user_id  uuid
)
  RETURNS text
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

  return (
    select stripe_customer_id
    from private.owner_configs
    where owner_id = arg_owner_id
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.set_owner_stripe_customer_id (
  arg_owner_id           text,
  arg_user_id            uuid,
  arg_stripe_customer_id text
)
  RETURNS text
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
declare
  let_stripe_customer_id text;
begin
  if not public.is_member(arg_owner_id, arg_user_id) then
    raise exception 'user % is not a member of owner %', arg_user_id, arg_owner_id
      using errcode = '42501';
  end if;

  insert into private.owner_configs (owner_id, stripe_customer_id)
  values (arg_owner_id, arg_stripe_customer_id)
  on conflict (owner_id) do update
    set stripe_customer_id = coalesce(
      private.owner_configs.stripe_customer_id,
      excluded.stripe_customer_id
    )
  returning stripe_customer_id into let_stripe_customer_id;

  return let_stripe_customer_id;
end;
$function$;

ALTER TABLE "private"."owner_configs"
  ADD CONSTRAINT "owner_configs_owner_id_fkey" FOREIGN KEY (owner_id) REFERENCES public.owners(id) ON DELETE CASCADE;

REVOKE ALL ON FUNCTION "public"."owner_stripe_customer_id"(text, uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."owner_stripe_customer_id"(text, uuid) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."set_owner_stripe_customer_id"(text, uuid, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."set_owner_stripe_customer_id"(text, uuid, text) TO "postgres", "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "private"."owner_configs" TO "postgres";

REVOKE ALL ON TABLE "public"."owners" FROM "anon";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE ON TABLE "public"."owners" TO "anon";

REVOKE ALL ("name") ON TABLE "public"."owners" FROM "authenticated";

GRANT UPDATE ("name") ON TABLE "public"."owners" TO "authenticated";

REVOKE ALL ON TABLE "public"."owners" FROM "authenticated";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE ON TABLE "public"."owners" TO "authenticated";
