DROP POLICY "owners_select" ON "public"."owners";

CREATE POLICY "owners_select_published_providers" ON "public"."owners"
  FOR SELECT
  TO "authenticated"
  USING (((EXISTS ( SELECT 1
   FROM public.services s
  WHERE ((s.owner_id = owners.id) AND (s.status = 'published'::text)))) OR public.is_member(id)));
