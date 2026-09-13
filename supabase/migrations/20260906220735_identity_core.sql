SET local check_function_bodies = off;

CREATE SCHEMA "private";

CREATE EXTENSION "pgtap" SCHEMA "extensions";

CREATE TABLE "public"."members" (
  "user_id"    uuid                     NOT NULL,
  "owner_id"   text                     NOT NULL,
  "role"       text                     NOT NULL DEFAULT 'admin'::text,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "members_pkey" PRIMARY KEY (user_id, owner_id),
  CONSTRAINT "members_role_valid" CHECK ((role = ANY (ARRAY['admin'::text, 'member'::text])))
);

ALTER TABLE "public"."members"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."owners" (
  "name"       text                     NOT NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "owners_name_not_blank" CHECK ((length(TRIM(BOTH FROM name)) > 0))
);

ALTER TABLE "public"."owners"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."service_categories" (
  "slug"        text    NOT NULL,
  "label"       text    NOT NULL,
  "description" text    NOT NULL,
  "sort_order"  integer NOT NULL DEFAULT 0,
  CONSTRAINT "service_categories_pkey" PRIMARY KEY (slug),
  CONSTRAINT "service_categories_slug_format" CHECK ((slug ~ '^[a-z][a-z_]{2,23}$'::text))
);

ALTER TABLE "public"."service_categories"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."users" (
  "id"         uuid                     NOT NULL,
  "email"      text                     NOT NULL,
  "first_name" text,
  "last_name"  text,
  "photo"      text,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "users_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."users"
  ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION private.generate_id (
  arg_entity text
)
  RETURNS text
  LANGUAGE plpgsql
  SET search_path TO 'extensions', 'public'
  AS $function$
declare
  let_alphabet constant text :=
    '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
  let_id_length constant integer := 14;
  let_result text := '';
  let_bytes bytea;
  let_byte integer;
  let_i integer;
begin
  if arg_entity !~ '^[a-z]{4}$' then
    raise exception
      'entity code must be exactly 4 lowercase letters, got %', arg_entity;
  end if;

  while length(let_result) < let_id_length loop
    let_bytes := extensions.gen_random_bytes(24);
    for let_i in 0..23 loop
      exit when length(let_result) >= let_id_length;
      let_byte := get_byte(let_bytes, let_i);
      -- 248 is 4 * 62. Discarding 248 through 255 removes modulo bias, so
      -- every character in the alphabet is equally likely.
      if let_byte < 248 then
        let_result := let_result || substr(let_alphabet, 1 + (let_byte % 62), 1);
      end if;
    end loop;
  end loop;

  return 'var_' || arg_entity || '_' || let_result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.handle_new_user()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'auth'
  AS $function$
declare
  let_owner_id text;
  let_workspace_name text;
begin
  let_workspace_name := 'Untitled Workspace';

  insert into public.owners (name)
  values (let_workspace_name)
  returning id into let_owner_id;

  insert into public.users (id, email)
  values (new.id, new.email);

  insert into public.members (user_id, owner_id, role)
  values (new.id, let_owner_id, 'admin');

  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.is_member (
  arg_owner_id text
)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public', 'auth'
  AS $function$
  select exists (
    select 1
    from public.members
    where user_id = (select auth.uid())
      and owner_id = arg_owner_id
  );
$function$;

ALTER TABLE "public"."users"
  ADD CONSTRAINT "users_id_fkey" FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."members"
  ADD CONSTRAINT "members_user_id_fkey" FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

CREATE UNIQUE INDEX members_one_per_user_idx ON public.members USING btree (user_id);

CREATE INDEX members_owner_id_idx ON public.members USING btree (owner_id);

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

CREATE POLICY "members_select" ON "public"."members"
  FOR SELECT
  TO "authenticated"
  USING (public.is_member(owner_id));

CREATE POLICY "service_categories_select" ON "public"."service_categories"
  FOR SELECT
  TO "anon", "authenticated"
  USING (true);

CREATE POLICY "users_select_self" ON "public"."users"
  FOR SELECT
  TO "authenticated"
  USING ((id = ( SELECT auth.uid() AS uid)));

COMMENT ON EXTENSION "pgtap" IS 'Unit testing for PostgreSQL';

COMMENT ON FUNCTION "private"."generate_id"(text) IS 'Generates a prefixed entity ID, for example var_ownr_A7xK9mQ2pL4tRs.';

COMMENT ON FUNCTION "public"."is_member"(text) IS 'Does the calling user belong to this owner? Called by every RLS policy.';

COMMENT ON INDEX "public"."members_one_per_user_idx" IS 'MVP only. Drop this to enable multi-org membership. Requires an active-org picker first.';

COMMENT ON TABLE "public"."members" IS 'Join table between users and owners. Authorization for humans runs through here.';

COMMENT ON TABLE "public"."owners" IS 'The economic entity. Balance, services, agents, and Stripe accounts all hang off this.';

COMMENT ON TABLE "public"."service_categories" IS 'Closed list. Services select one. Consent screens scope agents against these.';

COMMENT ON TABLE "public"."users" IS 'A human login. Authorization runs through members, never through this table directly.';

GRANT EXECUTE ON FUNCTION "private"."generate_id"(text) TO "authenticated", "postgres", "service_role";

GRANT EXECUTE ON FUNCTION "public"."handle_new_user"() TO PUBLIC, "anon", "authenticated", "postgres", "service_role";

GRANT EXECUTE ON FUNCTION "public"."is_member"(text) TO PUBLIC, "anon", "authenticated", "postgres", "service_role";

GRANT CREATE, USAGE ON SCHEMA "private" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."members" TO "anon", "authenticated", "postgres", "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."owners" TO "anon", "authenticated", "postgres", "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."service_categories" TO "anon", "authenticated", "postgres", "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."users" TO "anon", "authenticated", "postgres", "service_role";

ALTER TABLE "public"."owners"
  ADD COLUMN "id" text NOT NULL DEFAULT private.generate_id('ownr'::text);

ALTER TABLE "public"."owners"
  ADD CONSTRAINT "owners_id_format" CHECK ((id ~ '^var_ownr_[0-9A-Za-z]{14}$'::text));

ALTER TABLE "public"."owners"
  ADD CONSTRAINT "owners_pkey" PRIMARY KEY (id);

ALTER TABLE "public"."members"
  ADD CONSTRAINT "members_owner_id_fkey" FOREIGN KEY (owner_id) REFERENCES public.owners(id) ON DELETE CASCADE;

CREATE POLICY "owners_select" ON "public"."owners"
  FOR SELECT
  TO "authenticated"
  USING (public.is_member(id));

CREATE POLICY "owners_update" ON "public"."owners"
  FOR UPDATE
  TO "authenticated"
  USING (public.is_member(id))
  WITH CHECK (public.is_member(id));
