revoke execute on function
  public.create_agent(text, text, uuid, integer, integer, text[])
  from anon, authenticated;
grant execute on function
  public.create_agent(text, text, uuid, integer, integer, text[])
  to service_role;

revoke execute on function
  public.submit_skill_intake(text, text, text, text, text, text, text)
  from anon, authenticated;
grant execute on function
  public.submit_skill_intake(text, text, text, text, text, text, text)
  to service_role;

revoke execute on function
  public.hit_rate_limit(text, integer, integer) from anon, authenticated;
grant execute on function
  public.hit_rate_limit(text, integer, integer) to service_role;

revoke execute on function
  public.exchange_device_code(text) from anon, authenticated;
grant execute on function
  public.exchange_device_code(text) to service_role;

revoke execute on function
  public.create_device_authorisation(text) from anon, authenticated;
grant execute on function
  public.create_device_authorisation(text) to service_role;

revoke execute on function public.publish_service(
  text, uuid, text, text, text, text, text[], jsonb, jsonb, text, integer, text, text, text, text
) from anon, authenticated;
grant execute on function public.publish_service(
  text, uuid, text, text, text, text, text[], jsonb, jsonb, text, integer, text, text, text, text
) to service_role;
revoke execute on function public.approve_oauth_grant(
  uuid, text, text, text, text, text, text, integer, integer
)
  from anon, authenticated;
grant execute on function public.approve_oauth_grant(
  uuid, text, text, text, text, text, text, integer, integer
)
  to service_role;

revoke execute on function public.exchange_oauth_code(text, text, text, text, text)
  from anon, authenticated;
grant execute on function public.exchange_oauth_code(text, text, text, text, text)
  to service_role;

revoke execute on function public.rotate_oauth_refresh_token(text, text, text)
  from anon, authenticated;
grant execute on function public.rotate_oauth_refresh_token(text, text, text)
  to service_role;

revoke execute on function public.record_signup_utm(uuid, text, text, text)
  from anon, authenticated;
grant execute on function public.record_signup_utm(uuid, text, text, text)
  to service_role;

-- R2: see the matching block in configs/001_function_grants.sql.
revoke execute on function public.handle_new_user() from anon, authenticated;
revoke execute on function public.handle_user_updated() from anon, authenticated;
revoke execute on function public.sync_agent_category_scope() from anon, authenticated;
revoke execute on function public.is_member(text, uuid) from anon, authenticated;
revoke execute on function public.is_member(text) from anon;
revoke execute on function public.is_agent_member(text) from anon;

-- The admin portal: see the matching block in configs/001_function_grants.sql.
revoke execute on function public.is_platform_admin(uuid) from anon, authenticated;
grant execute on function public.is_platform_admin(uuid) to service_role;

revoke execute on function public.admin_overview(uuid) from anon, authenticated;
grant execute on function public.admin_overview(uuid) to service_role;

revoke execute on function public.admin_signups_by_week(uuid, integer)
  from anon, authenticated;
grant execute on function public.admin_signups_by_week(uuid, integer)
  to service_role;

revoke execute on function public.admin_recent_signups(uuid, integer)
  from anon, authenticated;
grant execute on function public.admin_recent_signups(uuid, integer)
  to service_role;

revoke execute on function public.admin_invocations_by_day(uuid, integer)
  from anon, authenticated;
grant execute on function public.admin_invocations_by_day(uuid, integer)
  to service_role;

revoke execute on function public.admin_top_services(uuid, integer, integer)
  from anon, authenticated;
grant execute on function public.admin_top_services(uuid, integer, integer)
  to service_role;

revoke execute on function public.admin_platform_position(uuid, bigint)
  from anon, authenticated;
grant execute on function public.admin_platform_position(uuid, bigint)
  to service_role;

-- Grant coupons: see the matching block in configs/001_function_grants.sql.
revoke execute on function public.admin_mint_grant_coupon(uuid, integer, timestamptz)
  from anon, authenticated;
grant execute on function public.admin_mint_grant_coupon(uuid, integer, timestamptz)
  to service_role;

revoke execute on function public.admin_grant_coupons(uuid, integer)
  from anon, authenticated;
grant execute on function public.admin_grant_coupons(uuid, integer)
  to service_role;

revoke execute on function public.redeem_grant_coupon(text, uuid, text)
  from anon, authenticated;
grant execute on function public.redeem_grant_coupon(text, uuid, text)
  to service_role;

-- Owner slugs and GitHub identities: see the matching block in
-- configs/001_function_grants.sql.
revoke execute on function public.suggest_owner_slug(uuid) from anon, authenticated;
grant execute on function public.suggest_owner_slug(uuid) to service_role;
revoke execute on function public.user_id_for_github_account(text) from anon, authenticated;
grant execute on function public.user_id_for_github_account(text) to service_role;

-- The email queue: see the matching block in configs/001_function_grants.sql.
revoke execute on function public.enqueue_email(jsonb) from anon, authenticated;
grant execute on function public.enqueue_email(jsonb) to service_role;
revoke execute on function public.read_queued_emails(integer, integer) from anon, authenticated;
grant execute on function public.read_queued_emails(integer, integer) to service_role;
revoke execute on function public.delete_queued_email(bigint) from anon, authenticated;
grant execute on function public.delete_queued_email(bigint) to service_role;
revoke execute on function public.archive_queued_email(bigint) from anon, authenticated;
grant execute on function public.archive_queued_email(bigint) to service_role;

-- The GitHub publishing app: see the matching block in
-- configs/001_function_grants.sql.
revoke execute on function public.connect_github_installation(bigint, text, uuid, bigint, text, text) from anon, authenticated;
grant execute on function public.connect_github_installation(bigint, text, uuid, bigint, text, text) to service_role;
revoke execute on function public.record_github_installation_event(bigint, text) from anon, authenticated;
grant execute on function public.record_github_installation_event(bigint, text) to service_role;
revoke execute on function public.record_github_delivery(text, bigint, bigint, text, text, text, bigint, text) from anon, authenticated;
grant execute on function public.record_github_delivery(text, bigint, bigint, text, text, text, bigint, text) to service_role;
revoke execute on function public.claim_github_delivery(text, integer) from anon, authenticated;
grant execute on function public.claim_github_delivery(text, integer) to service_role;
revoke execute on function public.due_github_deliveries(integer) from anon, authenticated;
grant execute on function public.due_github_deliveries(integer) to service_role;
revoke execute on function public.set_github_delivery_check_run(text, bigint) from anon, authenticated;
grant execute on function public.set_github_delivery_check_run(text, bigint) to service_role;
revoke execute on function public.record_github_delivery_error(text, text) from anon, authenticated;
grant execute on function public.record_github_delivery_error(text, text) to service_role;
revoke execute on function public.finish_github_delivery(text, text, text, uuid, text) from anon, authenticated;
grant execute on function public.finish_github_delivery(text, text, text, uuid, text) to service_role;
revoke execute on function public.rerun_github_delivery(bigint, bigint) from anon, authenticated;
grant execute on function public.rerun_github_delivery(bigint, bigint) to service_role;

-- Publishing skills: see the matching block in configs/001_function_grants.sql.
revoke execute on function public.publish_skill(text, uuid, text, text, text, text, jsonb, jsonb, jsonb) from anon, authenticated;
grant execute on function public.publish_skill(text, uuid, text, text, text, text, jsonb, jsonb, jsonb) to service_role;
revoke execute on function public.new_skill_id() from anon, authenticated;
grant execute on function public.new_skill_id() to service_role;
revoke execute on function public.deprecate_missing_skills(text, uuid, bigint, text[]) from anon, authenticated;
grant execute on function public.deprecate_missing_skills(text, uuid, bigint, text[]) to service_role;
revoke execute on function public.request_skill_link(text, text, text) from anon, authenticated;
grant execute on function public.request_skill_link(text, text, text) to service_role;
revoke execute on function public.approve_skill_link(bigint, uuid) from anon, authenticated;
grant execute on function public.approve_skill_link(bigint, uuid) to service_role;
revoke execute on function public.decline_skill_link(bigint, uuid) from anon, authenticated;
grant execute on function public.decline_skill_link(bigint, uuid) to service_role;
revoke execute on function public.disconnect_skill_repository(text, uuid) from anon, authenticated;
grant execute on function public.disconnect_skill_repository(text, uuid) to service_role;

-- Installing skills: see the matching block in configs/001_function_grants.sql.
revoke execute on function public.install_skill(text, text, text[], uuid) from anon, authenticated;
grant execute on function public.install_skill(text, text, text[], uuid) to service_role;
revoke execute on function public.skill_install_stats(text, uuid, text) from anon, authenticated;
grant execute on function public.skill_install_stats(text, uuid, text) to service_role;
revoke execute on function public.record_skill_check_in(text) from anon, authenticated;
grant execute on function public.record_skill_check_in(text) to service_role;
revoke execute on function public.skill_version_usage(text, uuid) from anon, authenticated;
grant execute on function public.skill_version_usage(text, uuid) to service_role;
revoke execute on function public.transaction_skills(text[], uuid) from anon, authenticated;
grant execute on function public.transaction_skills(text[], uuid) to service_role;
revoke execute on function public.skill_reviews_for_creator(text, uuid) from anon, authenticated;
grant execute on function public.skill_reviews_for_creator(text, uuid) to service_role;
revoke execute on function public.deprecate_skill(text, uuid) from anon, authenticated;
grant execute on function public.deprecate_skill(text, uuid) to service_role;
revoke execute on function public.stale_skill_uploads(integer) from anon, authenticated;
grant execute on function public.stale_skill_uploads(integer) to service_role;
revoke execute on function public.record_github_scan(bigint, bigint, text, text, text, bigint, text, uuid) from anon, authenticated;
grant execute on function public.record_github_scan(bigint, bigint, text, text, text, bigint, text, uuid) to service_role;
revoke execute on function public.skill_price_change_recipients(text, integer, integer) from anon, authenticated;
grant execute on function public.skill_price_change_recipients(text, integer, integer) to service_role;
revoke execute on function public.search_skills(text, text, integer, text) from anon, authenticated;
grant execute on function public.search_skills(text, text, integer, text) to service_role;
revoke execute on function public.review_skill(text, text, integer, integer, integer, bigint, bigint, text, text, text) from anon, authenticated;
grant execute on function public.review_skill(text, text, integer, integer, integer, bigint, bigint, text, text, text) to service_role;
revoke execute on function public.submit_report(text, text, text, text) from anon, authenticated;
grant execute on function public.submit_report(text, text, text, text) to service_role;
revoke execute on function public.deliver_skill_update(text, text, boolean) from anon, authenticated;
grant execute on function public.deliver_skill_update(text, text, boolean) to service_role;
revoke execute on function public.reverse_charge(text, text, text) from anon, authenticated;
grant execute on function public.reverse_charge(text, text, text) to service_role;
