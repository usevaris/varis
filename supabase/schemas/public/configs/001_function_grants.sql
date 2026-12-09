-- Function grants.
--
-- Separate file because pg-delta mis-parses a dollar-quoted function body when
-- another statement follows it in the same file.
--
-- Supabase's default privileges grant execute to PUBLIC, anon, and
-- authenticated whenever a function is created, including when pg-delta drops
-- and recreates one after a signature change. A service_role-only function
-- therefore needs both `revoke all ... from public` here and the named-role
-- revoke in 000_grants.sql. Revoking PUBLIC alone leaves the explicit anon and
-- authenticated grants in place.
--
-- The sync emits the named-role revokes only when the function already exists
-- with those grants. When a signature change drops and recreates it, the
-- default privileges re-grant anon and authenticated and the sync emits only
-- the PUBLIC revoke (seen 2026-09-26 on publish_service and update_service).
-- After any signature change, apply the migration, then run the sync again:
-- the second pass sees the re-granted roles and emits their revokes. The
-- privilege tests in service_test.sql fail until both are applied.

-- These two lines do work: they revoke the PUBLIC grant and add service_role.
revoke all on function public.create_agent(text, text, uuid, integer, integer, text[])
  from public;

grant execute on function public.create_agent(text, text, uuid, integer, integer, text[])
  to service_role;

revoke all on function public.publish_service(
  text, uuid, text, text, text, text, text[], jsonb, jsonb, text, integer, text, text, text, text
) from public;

grant execute on function public.publish_service(
  text, uuid, text, text, text, text, text[], jsonb, jsonb, text, integer, text, text, text, text
) to service_role;

revoke all on function public.create_device_authorisation(text) from public;

grant execute on function public.create_device_authorisation(text)
  to service_role;

revoke all on function public.submit_skill_intake(text, text, text, text, text, text, text)
  from public;

grant execute on function public.submit_skill_intake(text, text, text, text, text, text, text)
  to service_role;

revoke all on function public.exchange_device_code(text) from public;

grant execute on function public.exchange_device_code(text) to service_role;

revoke all on function public.hit_rate_limit(text, integer, integer) from public;

grant execute on function public.hit_rate_limit(text, integer, integer) to service_role;

revoke all on function public.approve_oauth_grant(
  uuid, text, text, text, text, text, text, integer, integer
) from public;

grant execute on function public.approve_oauth_grant(
  uuid, text, text, text, text, text, text, integer, integer
) to service_role;

revoke all on function public.exchange_oauth_code(text, text, text, text, text) from public;

grant execute on function public.exchange_oauth_code(text, text, text, text, text) to service_role;

revoke all on function public.rotate_oauth_refresh_token(text, text, text) from public;

grant execute on function public.rotate_oauth_refresh_token(text, text, text) to service_role;

revoke all on function private.revoke_oauth_grant(text) from public;
revoke all on function private.issue_oauth_tokens(text) from public;

revoke all on function private.hit_rate_limit_at(text, integer, integer, timestamptz)
  from public;

revoke all on function private.generate_user_code() from public;

revoke all on function private.generate_secret(text, integer) from public;
revoke all on function private.hash_secret(text) from public;

grant execute on function private.generate_secret(text, integer) to service_role;
grant execute on function private.hash_secret(text) to service_role;

-- Helpers called inside row-level security policies. Policies run as the
-- invoking role, so authenticated needs execute or every dashboard read fails.
grant execute on function public.is_member(text) to authenticated;
grant execute on function public.is_agent_member(text) to authenticated;
-- Security definer functions nobody outside the database calls (R2, from the
-- Supabase security advisor). Each was executable by anon and authenticated
-- through /rest/v1/rpc.
--
-- Trigger functions: Postgres checks EXECUTE only when a trigger is created,
-- never when it fires, so revoking it leaves every trigger working.
revoke all on function public.handle_new_user() from public;
revoke all on function public.handle_user_updated() from public;
revoke all on function public.sync_agent_category_scope() from public;

-- The two-argument is_member answers "is this user a member of this owner?"
-- for any user, so a browser could probe other people's memberships. Only
-- security definer functions call it, and they run as its owner.
revoke all on function public.is_member(text, uuid) from public;

-- The policy helpers stay with authenticated (above). No policy applies to
-- anon, so anon never needs them.
revoke all on function public.is_member(text) from public;
revoke all on function public.is_agent_member(text) from public;

revoke all on function public.record_signup_utm(uuid, text, text, text) from public;

grant execute on function public.record_signup_utm(uuid, text, text, text)
  to service_role;

-- The admin portal (helpers/platform_admin.sql). service_role only: each
-- function checks the acting user against private.platform_admins itself.
revoke all on function public.is_platform_admin(uuid) from public;
revoke all on function public.admin_overview(uuid) from public;
revoke all on function public.admin_signups_by_week(uuid, integer) from public;
revoke all on function public.admin_recent_signups(uuid, integer) from public;
revoke all on function public.admin_invocations_by_day(uuid, integer) from public;
revoke all on function public.admin_top_services(uuid, integer, integer) from public;
revoke all on function public.admin_platform_position(uuid, bigint) from public;

grant execute on function public.is_platform_admin(uuid) to service_role;
grant execute on function public.admin_overview(uuid) to service_role;
grant execute on function public.admin_signups_by_week(uuid, integer) to service_role;
grant execute on function public.admin_recent_signups(uuid, integer) to service_role;
grant execute on function public.admin_invocations_by_day(uuid, integer) to service_role;
grant execute on function public.admin_top_services(uuid, integer, integer) to service_role;
grant execute on function public.admin_platform_position(uuid, bigint) to service_role;

revoke all on function private.require_platform_admin(uuid) from public;
revoke all on function private.platform_admin_owner_ids() from public;
revoke all on function private.settled_unreversed_spend() from public;

-- Grant coupons (helpers/grant_coupons.sql). service_role only: the admin
-- functions check private.platform_admins, and redeem checks membership.
revoke all on function public.admin_mint_grant_coupon(uuid, integer, timestamptz) from public;
revoke all on function public.admin_grant_coupons(uuid, integer) from public;
revoke all on function public.redeem_grant_coupon(text, uuid, text) from public;

grant execute on function public.admin_mint_grant_coupon(uuid, integer, timestamptz) to service_role;
grant execute on function public.admin_grant_coupons(uuid, integer) to service_role;
grant execute on function public.redeem_grant_coupon(text, uuid, text) to service_role;

revoke all on function private.generate_coupon_code() from public;

-- Owner slugs and GitHub identities, for the dashboard and the GitHub
-- publishing webhook, which run as service_role. A browser has no business
-- probing which user owns a GitHub account.
revoke all on function public.suggest_owner_slug(uuid) from public;
grant execute on function public.suggest_owner_slug(uuid) to service_role;
revoke all on function public.user_id_for_github_account(text) from public;
grant execute on function public.user_id_for_github_account(text) to service_role;

-- The email queue (public/helpers/email_queue.sql), for lib/email/queue.ts on
-- service_role. A browser that could enqueue would send mail as Varis.
revoke all on function public.enqueue_email(jsonb) from public;
grant execute on function public.enqueue_email(jsonb) to service_role;
revoke all on function public.read_queued_emails(integer, integer) from public;
grant execute on function public.read_queued_emails(integer, integer) to service_role;
revoke all on function public.delete_queued_email(bigint) from public;
grant execute on function public.delete_queued_email(bigint) to service_role;
revoke all on function public.archive_queued_email(bigint) from public;
grant execute on function public.archive_queued_email(bigint) to service_role;

-- The GitHub publishing app (public/helpers/github_installations.sql and
-- github_deliveries.sql), for the setup callback, the webhook, and the retry
-- job on service_role. A browser that could call them would connect someone
-- else's installation or forge pushes.
revoke all on function public.connect_github_installation(bigint, text, uuid, bigint, text, text) from public;
grant execute on function public.connect_github_installation(bigint, text, uuid, bigint, text, text) to service_role;
revoke all on function public.record_github_installation_event(bigint, text) from public;
grant execute on function public.record_github_installation_event(bigint, text) to service_role;
revoke all on function public.record_github_delivery(text, bigint, bigint, text, text, text, bigint, text) from public;
grant execute on function public.record_github_delivery(text, bigint, bigint, text, text, text, bigint, text) to service_role;
revoke all on function public.claim_github_delivery(text, integer) from public;
grant execute on function public.claim_github_delivery(text, integer) to service_role;
revoke all on function public.due_github_deliveries(integer) from public;
grant execute on function public.due_github_deliveries(integer) to service_role;
revoke all on function public.set_github_delivery_check_run(text, bigint) from public;
grant execute on function public.set_github_delivery_check_run(text, bigint) to service_role;
revoke all on function public.record_github_delivery_error(text, text) from public;
grant execute on function public.record_github_delivery_error(text, text) to service_role;
revoke all on function public.finish_github_delivery(text, text, text, uuid, text) from public;
grant execute on function public.finish_github_delivery(text, text, text, uuid, text) to service_role;
revoke all on function public.rerun_github_delivery(bigint, bigint) from public;
grant execute on function public.rerun_github_delivery(bigint, bigint) to service_role;

-- Publishing skills (public/helpers/skills.sql), for the GitHub delivery
-- run and the dashboard on service_role. A browser that could call them
-- would publish or relink skills as anyone.
revoke all on function public.publish_skill(text, uuid, text, text, text, text, jsonb, jsonb, jsonb) from public;
grant execute on function public.publish_skill(text, uuid, text, text, text, text, jsonb, jsonb, jsonb) to service_role;
revoke all on function public.new_skill_id() from public;
grant execute on function public.new_skill_id() to service_role;
revoke all on function public.deprecate_missing_skills(text, uuid, bigint, text[]) from public;
grant execute on function public.deprecate_missing_skills(text, uuid, bigint, text[]) to service_role;
revoke all on function public.request_skill_link(text, text, text) from public;
grant execute on function public.request_skill_link(text, text, text) to service_role;
revoke all on function public.approve_skill_link(bigint, uuid) from public;
grant execute on function public.approve_skill_link(bigint, uuid) to service_role;
revoke all on function public.decline_skill_link(bigint, uuid) from public;
grant execute on function public.decline_skill_link(bigint, uuid) to service_role;
revoke all on function public.disconnect_skill_repository(text, uuid) from public;
grant execute on function public.disconnect_skill_repository(text, uuid) to service_role;

-- Installing skills and charging for them (public/helpers/skill_installs.sql),
-- for get_skill and the CLI on service_role. A browser that could call them
-- would install on, and charge, any agent.
revoke all on function public.install_skill(text, text, text[], uuid) from public;
grant execute on function public.install_skill(text, text, text[], uuid) to service_role;
revoke all on function public.skill_install_stats(text, uuid, text) from public;
grant execute on function public.skill_install_stats(text, uuid, text) to service_role;
revoke all on function public.record_skill_check_in(text) from public;
grant execute on function public.record_skill_check_in(text) to service_role;
revoke all on function public.skill_version_usage(text, uuid) from public;
grant execute on function public.skill_version_usage(text, uuid) to service_role;
revoke all on function public.transaction_skills(text[], uuid) from public;
grant execute on function public.transaction_skills(text[], uuid) to service_role;
revoke all on function public.skill_reviews_for_creator(text, uuid) from public;
grant execute on function public.skill_reviews_for_creator(text, uuid) to service_role;
revoke all on function public.deprecate_skill(text, uuid) from public;
grant execute on function public.deprecate_skill(text, uuid) to service_role;
revoke all on function public.stale_skill_uploads(integer) from public;
grant execute on function public.stale_skill_uploads(integer) to service_role;
revoke all on function public.record_github_scan(bigint, bigint, text, text, text, bigint, text, uuid) from public;
grant execute on function public.record_github_scan(bigint, bigint, text, text, text, bigint, text, uuid) to service_role;
revoke all on function public.skill_price_change_recipients(text, integer, integer) from public;
grant execute on function public.skill_price_change_recipients(text, integer, integer) to service_role;
revoke all on function public.search_skills(text, text, integer, text) from public;
grant execute on function public.search_skills(text, text, integer, text) to service_role;
revoke all on function public.review_skill(text, text, integer, integer, integer, bigint, bigint, text, text, text) from public;
grant execute on function public.review_skill(text, text, integer, integer, integer, bigint, bigint, text, text, text) to service_role;
revoke all on function public.submit_report(text, text, text, text) from public;
grant execute on function public.submit_report(text, text, text, text) to service_role;
revoke all on function public.deliver_skill_update(text, text, boolean) from public;
grant execute on function public.deliver_skill_update(text, text, boolean) to service_role;
revoke all on function public.reverse_charge(text, text, text) from public;
grant execute on function public.reverse_charge(text, text, text) to service_role;
