SET local check_function_bodies = off;

ALTER TABLE "public"."agent_credentials"
  DROP CONSTRAINT "agent_credentials_key_has_no_oauth_fields";

ALTER TABLE "public"."agent_credentials"
  DROP COLUMN "client_id";

ALTER TABLE "public"."agent_credentials"
  DROP COLUMN "client_name";

ALTER TABLE "public"."agents"
  ADD COLUMN "client_id" text;

ALTER TABLE "public"."agents"
  ADD COLUMN "client_name" text;

CREATE OR REPLACE FUNCTION public.sync_agent_category_scope()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public'
  AS $function$
declare
  let_agent_id text;
  let_count integer;
begin
  if tg_op = 'DELETE' then
    let_agent_id := old.agent_id;
  else
    let_agent_id := new.agent_id;
  end if;

  select count(*) into let_count
  from public.agent_categories
  where agent_id = let_agent_id;

  update public.agents
  set category_scope = case when let_count = 0 then 'all' else 'listed' end
  where id = let_agent_id;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$function$;

CREATE UNIQUE INDEX agents_owner_client_idx ON public.agents USING btree (owner_id, client_id)
  WHERE (client_id IS NOT NULL);

CREATE TRIGGER agent_categories_sync_scope
  AFTER INSERT OR DELETE ON public.agent_categories
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_agent_category_scope();

GRANT EXECUTE ON FUNCTION "public"."sync_agent_category_scope"() TO PUBLIC, "anon", "authenticated", "postgres", "service_role";
