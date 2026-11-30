SET local check_function_bodies = off;

CREATE OR REPLACE FUNCTION private.check_category_domain()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path TO 'public', 'pg_temp'
  AS $function$
declare
  let_domain text := tg_argv[0];
begin
  if not exists (
    select 1
    from public.categories as c
    where c.slug = new.category_slug
      and let_domain = any (c.domains)
  ) then
    raise exception 'category_outside_domain'
      using errcode = '23503',
            detail = format('%s is not a %s category.', new.category_slug, let_domain);
  end if;

  return new;
end;
$function$;

CREATE TRIGGER service_category_assignments_domain_trigger
  BEFORE INSERT OR UPDATE OF category_slug ON public.service_category_assignments
  FOR EACH ROW
  EXECUTE FUNCTION private.check_category_domain('service');

COMMENT ON COLUMN "public"."categories"."domains" IS 'Which products may use the category: service, skill, or both.';

COMMENT ON TABLE "public"."categories" IS 'Closed list shared by services and skills; domains says which each is for. Consent screens scope agents against these.';

GRANT EXECUTE ON FUNCTION "private"."check_category_domain"() TO "postgres";
