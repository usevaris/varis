CREATE POLICY "services_insert_member" ON "public"."services"
  FOR INSERT
  TO "authenticated"
  WITH CHECK (public.is_member(owner_id));
