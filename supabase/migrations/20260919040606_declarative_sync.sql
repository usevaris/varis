DROP POLICY "service_category_assignments_select_member" ON "public"."service_category_assignments";

DROP POLICY "services_select_member" ON "public"."services";

CREATE INDEX services_owner_published_idx ON public.services USING btree (owner_id)
  WHERE (status = 'published'::text);

CREATE POLICY "service_category_assignments_select_member" ON "public"."service_category_assignments"
  FOR SELECT
  TO "authenticated"
  USING ((EXISTS ( SELECT 1
   FROM public.services s
  WHERE ((s.id = service_category_assignments.service_id) AND (public.is_member(s.owner_id) OR (s.status = 'published'::text))))));

CREATE POLICY "services_select_member" ON "public"."services"
  FOR SELECT
  TO "authenticated"
  USING ((public.is_member(owner_id) OR (status = 'published'::text)));
