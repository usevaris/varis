revoke execute on function
  public.create_agent(text, text, uuid, integer, integer, text[])
  from anon, authenticated;
grant execute on function
  public.create_agent(text, text, uuid, integer, integer, text[])
  to service_role;

revoke execute on function
  public.create_developer_key(text, text, uuid) from anon, authenticated;
grant execute on function
  public.create_developer_key(text, text, uuid) to service_role;

revoke execute on function
  public.revoke_developer_key(text, uuid) from anon, authenticated;
grant execute on function
  public.revoke_developer_key(text, uuid) to service_role;

revoke execute on function
  public.exchange_device_code(text) from anon, authenticated;
grant execute on function
  public.exchange_device_code(text) to service_role;

revoke execute on function
  public.create_device_authorisation(text) from anon, authenticated;
grant execute on function
  public.create_device_authorisation(text) to service_role;

revoke execute on function public.publish_service(
  text, uuid, text, text, text, text, text[], jsonb, jsonb, text, integer, text, text, text
) from anon, authenticated;
grant execute on function public.publish_service(
  text, uuid, text, text, text, text, text[], jsonb, jsonb, text, integer, text, text, text
) to service_role;