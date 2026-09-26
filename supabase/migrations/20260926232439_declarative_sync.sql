SET local check_function_bodies = off;

CREATE TABLE "private"."waitlist" (
  "id"    bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  "email" text   NOT NULL,
  CONSTRAINT "waitlist_email_length" CHECK (((char_length(email) >= 3) AND (char_length(email) <= 254))),
  CONSTRAINT "waitlist_email_normalised" CHECK ((email = lower(TRIM(BOTH FROM email)))),
  CONSTRAINT "waitlist_email_unique" UNIQUE (email),
  CONSTRAINT "waitlist_pkey" PRIMARY KEY (id)
);

ALTER TABLE "private"."waitlist"
  ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.join_waitlist (
  arg_email text
)
  RETURNS boolean
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
declare
  let_email text := lower(trim(arg_email));
  let_id bigint;
begin
  if let_email is null
    or char_length(let_email) > 254
    or let_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
  then
    raise exception 'invalid_email' using errcode = '22023';
  end if;

  insert into private.waitlist (email)
  values (let_email)
  on conflict (email) do nothing
  returning id into let_id;

  return let_id is not null;
end;
$function$;

COMMENT ON FUNCTION "public"."join_waitlist"(text) IS 'Adds an email to private.waitlist. True if new, false if already listed.';

COMMENT ON TABLE "private"."waitlist" IS 'Waitlist sign-ups from the marketing page. Written only through public.join_waitlist.';

REVOKE ALL ON FUNCTION "public"."join_waitlist"(text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."join_waitlist"(text) TO "postgres", "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "private"."waitlist" TO "postgres";
