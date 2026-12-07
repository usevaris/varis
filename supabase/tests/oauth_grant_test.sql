-- supabase/tests/oauth_grant_test.sql
--
-- approve_oauth_grant, exchange_oauth_code, and rotate_oauth_refresh_token:
-- the database half of OAuth for MCP. The routes that call them are covered
-- by app/api/v1/oauth/token/route.test.ts.

begin;
select plan(45);

insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'alice@example.test'),
  ('22222222-2222-2222-2222-222222222222', 'bob@example.test');

create temporary table t_ctx on commit drop as
select
  (select owner_id from public.members
   where user_id = '11111111-1111-1111-1111-111111111111') as alice_owner,
  'https://claude.ai/oauth/claude-code-client-metadata'::text as client_id,
  'http://localhost:51234/callback'::text as redirect_uri,
  -- RFC 7636 appendix B.
  'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM'::text as challenge,
  'https://api.usevaris.com/v1/mcp'::text as resource;

-- Approve -------------------------------------------------------------------

create temporary table t_first on commit drop as
select * from public.approve_oauth_grant(
  '11111111-1111-1111-1111-111111111111',
  (select alice_owner from t_ctx), (select client_id from t_ctx), '  Claude Code  ',
  (select redirect_uri from t_ctx), (select challenge from t_ctx),
  (select resource from t_ctx), 50000, 1000);

select matches((select code from t_first), '^var_oac_[0-9A-Za-z]{40}$',
  'approval returns a var_oac_ code');

select is(
  (select row(name, client_id, client_name, daily_credit_limit,
              per_call_credit_limit, category_scope, created_by_user_id::text)::text
   from public.agents where id = (select agent_id from t_first)),
  row('Claude Code', (select client_id from t_ctx), 'Claude Code', 50000, 1000,
      'all', '11111111-1111-1111-1111-111111111111')::text,
  'the first approval creates an agent named after the client, with the chosen limits and all categories');

select is(
  (select code_hash from public.oauth_grants where id = (select grant_id from t_first)),
  private.hash_secret((select code from t_first)),
  'only the hash of the code is stored');

select throws_ok(
  format($$ select * from public.approve_oauth_grant(
    '22222222-2222-2222-2222-222222222222', %L, 'https://evil.example/c', 'Evil',
    'https://evil.example/cb', %L, %L, null, null) $$,
    (select alice_owner from t_ctx), (select challenge from t_ctx), (select resource from t_ctx)),
  '42501', null,
  'a non-member cannot approve a client for another owner');

-- Exchange ------------------------------------------------------------------

create temporary table t_tokens on commit drop as
select * from public.exchange_oauth_code(
  private.hash_secret((select code from t_first)),
  (select client_id from t_ctx), (select redirect_uri from t_ctx),
  (select challenge from t_ctx), (select resource from t_ctx));

select is((select outcome from t_tokens), 'issued', 'a fresh code is exchanged');
select matches((select access_token from t_tokens), '^var_oat_[0-9A-Za-z]{40}$',
  'the access token is a var_oat_ secret');
select matches((select refresh_token from t_tokens), '^var_ort_[0-9A-Za-z]{40}$',
  'the refresh token is a var_ort_ secret');
select is((select access_expires_at from t_tokens), now() + interval '1 hour',
  'the access token lasts an hour');

select is(
  (select row(agent_id, credential_type, grant_id, display_prefix, expires_at)::text
   from public.agent_credentials
   where secret_hash = private.hash_secret((select access_token from t_tokens))),
  row((select agent_id from t_first), 'oauth', (select grant_id from t_first),
      substr((select access_token from t_tokens), 1, 14),
      now() + interval '1 hour')::text,
  'the access token is an oauth credential on the agent, under the grant');

select is(
  (select row(refresh_hash, refresh_expires_at, previous_refresh_hash)::text
   from public.oauth_grants where id = (select grant_id from t_first)),
  row(private.hash_secret((select refresh_token from t_tokens)),
      now() + interval '180 days', null::text)::text,
  'the grant holds the refresh hash for 180 days, with nothing replaced yet');

select is(
  (select outcome from public.exchange_oauth_code(
    private.hash_secret((select code from t_first)),
    (select client_id from t_ctx), (select redirect_uri from t_ctx),
    (select challenge from t_ctx), null)),
  'invalid_grant',
  'a code works once');

select isnt(
  (select revoked_at from public.oauth_grants where id = (select grant_id from t_first)),
  null,
  'a reused code revokes its grant');

select isnt(
  (select revoked_at from public.agent_credentials
   where secret_hash = private.hash_secret((select access_token from t_tokens))),
  null,
  'a reused code revokes the access token it issued');

select is(
  (select outcome from public.rotate_oauth_refresh_token(
    private.hash_secret((select refresh_token from t_tokens)),
    (select client_id from t_ctx), null)),
  'invalid_grant',
  'a reused code kills the refresh token too');

-- Exchange failures ---------------------------------------------------------

create temporary table t_second on commit drop as
select * from public.approve_oauth_grant(
  '11111111-1111-1111-1111-111111111111',
  (select alice_owner from t_ctx), (select client_id from t_ctx), 'Claude Code',
  (select redirect_uri from t_ctx), (select challenge from t_ctx),
  (select resource from t_ctx), null, null);

select is(
  (select outcome from public.exchange_oauth_code(
    private.hash_secret((select code from t_second)),
    (select client_id from t_ctx), (select redirect_uri from t_ctx),
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', null)),
  'invalid_grant',
  'a wrong verifier fails');

select is(
  (select outcome from public.exchange_oauth_code(
    private.hash_secret((select code from t_second)),
    'https://evil.example/client', (select redirect_uri from t_ctx),
    (select challenge from t_ctx), null)),
  'invalid_grant',
  'another client_id fails');

select is(
  (select outcome from public.exchange_oauth_code(
    private.hash_secret((select code from t_second)),
    (select client_id from t_ctx), 'http://localhost:9999/callback',
    (select challenge from t_ctx), null)),
  'invalid_grant',
  'another redirect_uri fails');

select is(
  (select outcome from public.exchange_oauth_code(
    private.hash_secret((select code from t_second)),
    (select client_id from t_ctx), (select redirect_uri from t_ctx),
    (select challenge from t_ctx), 'https://api.usevaris.com/v1/invoke')),
  'invalid_target',
  'a mismatched resource fails exchange with invalid_target');

select is(
  (select code_used_at from public.oauth_grants where id = (select grant_id from t_second)),
  null,
  'failed exchanges leave the code unused');

select is(
  (select outcome from public.exchange_oauth_code(
    private.hash_secret('var_oac_' || repeat('z', 40)),
    (select client_id from t_ctx), (select redirect_uri from t_ctx),
    (select challenge from t_ctx), null)),
  'invalid_grant',
  'an unknown code fails');

update public.oauth_grants
set code_expires_at = now() - interval '1 second'
where id = (select grant_id from t_second);

select is(
  (select outcome from public.exchange_oauth_code(
    private.hash_secret((select code from t_second)),
    (select client_id from t_ctx), (select redirect_uri from t_ctx),
    (select challenge from t_ctx), null)),
  'invalid_grant',
  'an expired code fails');

-- Reconnect -----------------------------------------------------------------

select is((select agent_id from t_second), (select agent_id from t_first),
  'reconnecting the same client reuses its agent');

select is(
  (select row(daily_credit_limit, per_call_credit_limit)::text
   from public.agents where id = (select agent_id from t_first)),
  row(null::integer, null::integer)::text,
  'reconnecting saves the limits approved this time');

create temporary table t_third on commit drop as
select * from public.approve_oauth_grant(
  '11111111-1111-1111-1111-111111111111',
  (select alice_owner from t_ctx), (select client_id from t_ctx), 'Claude Code',
  (select redirect_uri from t_ctx), (select challenge from t_ctx),
  (select resource from t_ctx), 20000, null);

select isnt(
  (select revoked_at from public.oauth_grants where id = (select grant_id from t_second)),
  null,
  'reconnecting revokes the older grant');

select is(
  (select count(*)::int from public.oauth_grants
   where agent_id = (select agent_id from t_first) and revoked_at is null),
  1,
  'the agent has exactly one live grant');

-- Rotation ------------------------------------------------------------------

create temporary table t_pair1 on commit drop as
select * from public.exchange_oauth_code(
  private.hash_secret((select code from t_third)),
  (select client_id from t_ctx), (select redirect_uri from t_ctx),
  (select challenge from t_ctx), (select resource from t_ctx));

select is(
  (select outcome from public.rotate_oauth_refresh_token(
    private.hash_secret((select refresh_token from t_pair1)),
    (select client_id from t_ctx), 'https://api.usevaris.com/v1/invoke')),
  'invalid_target',
  'a mismatched resource fails refresh with invalid_target');

select is(
  (select outcome from public.rotate_oauth_refresh_token(
    private.hash_secret((select refresh_token from t_pair1)),
    'https://evil.example/client', null)),
  'invalid_grant',
  'another client cannot use the refresh token');

create temporary table t_pair2 on commit drop as
select * from public.rotate_oauth_refresh_token(
  private.hash_secret((select refresh_token from t_pair1)),
  (select client_id from t_ctx), (select resource from t_ctx));

select is((select outcome from t_pair2), 'issued', 'a live refresh token rotates');
select isnt((select refresh_token from t_pair2), (select refresh_token from t_pair1),
  'rotation returns a new refresh token');

select is(
  (select row(refresh_hash, previous_refresh_hash)::text
   from public.oauth_grants where id = (select grant_id from t_third)),
  row(private.hash_secret((select refresh_token from t_pair2)),
      private.hash_secret((select refresh_token from t_pair1)))::text,
  'the old refresh hash moves to previous_refresh_hash');

select is(
  (select count(*)::int from public.agent_credentials
   where grant_id = (select grant_id from t_third) and revoked_at is null),
  2,
  'rotation issues a new access token and leaves the last to expire');

select is(
  (select outcome from public.rotate_oauth_refresh_token(
    private.hash_secret((select refresh_token from t_pair1)),
    (select client_id from t_ctx), null)),
  'invalid_grant',
  'a replaced refresh token fails');

select isnt(
  (select revoked_at from public.oauth_grants where id = (select grant_id from t_third)),
  null,
  'a replaced refresh token used again revokes the grant');

select is(
  (select count(*)::int from public.agent_credentials
   where grant_id = (select grant_id from t_third) and revoked_at is null),
  0,
  'refresh reuse revokes every access token under the grant');

select is(
  (select outcome from public.rotate_oauth_refresh_token(
    private.hash_secret((select refresh_token from t_pair2)),
    (select client_id from t_ctx), null)),
  'invalid_grant',
  'refresh reuse kills the newest refresh token too');

-- Revoked agent -------------------------------------------------------------

create temporary table t_fourth on commit drop as
select * from public.approve_oauth_grant(
  '11111111-1111-1111-1111-111111111111',
  (select alice_owner from t_ctx), (select client_id from t_ctx), 'Claude Code',
  (select redirect_uri from t_ctx), (select challenge from t_ctx),
  (select resource from t_ctx), null, null);

create temporary table t_pair3 on commit drop as
select * from public.exchange_oauth_code(
  private.hash_secret((select code from t_fourth)),
  (select client_id from t_ctx), (select redirect_uri from t_ctx),
  (select challenge from t_ctx), null);

update public.agents set revoked_at = now()
where id = (select agent_id from t_fourth);

select is(
  (select outcome from public.rotate_oauth_refresh_token(
    private.hash_secret((select refresh_token from t_pair3)),
    (select client_id from t_ctx), null)),
  'invalid_grant',
  'a revoked agent cannot refresh');

create temporary table t_fifth on commit drop as
select * from public.approve_oauth_grant(
  '11111111-1111-1111-1111-111111111111',
  (select alice_owner from t_ctx), (select client_id from t_ctx), 'Claude Code',
  (select redirect_uri from t_ctx), (select challenge from t_ctx),
  (select resource from t_ctx), 10000, 500);

select is((select agent_id from t_fifth), (select agent_id from t_fourth),
  'reconnecting after the agent was revoked revives the same agent');

select is(
  (select row(revoked_at is null, daily_credit_limit, per_call_credit_limit)::text
   from public.agents where id = (select agent_id from t_fifth)),
  row(true, 10000, 500)::text,
  'the revived agent is active again, with the limits approved this time');

select is(
  (select outcome from public.rotate_oauth_refresh_token(
    private.hash_secret((select refresh_token from t_pair3)),
    (select client_id from t_ctx), null)),
  'invalid_grant',
  'a refresh token from before the revoke stays dead after the revival');

select is(
  (select outcome from public.exchange_oauth_code(
    private.hash_secret((select code from t_fifth)),
    (select client_id from t_ctx), (select redirect_uri from t_ctx),
    (select challenge from t_ctx), null)),
  'issued',
  'the revived agent connects');

-- Revival matches the user who approved, too. An owner has one member in
-- the MVP, so another member's agent is simulated by clearing
-- created_by_user_id on the revoked agent.
update public.agents set revoked_at = now()
where id = (select agent_id from t_fifth);

update public.agents set created_by_user_id = null
where id = (select agent_id from t_fifth);

create temporary table t_sixth on commit drop as
select * from public.approve_oauth_grant(
  '11111111-1111-1111-1111-111111111111',
  (select alice_owner from t_ctx), (select client_id from t_ctx), 'Claude Code',
  (select redirect_uri from t_ctx), (select challenge from t_ctx),
  (select resource from t_ctx), 10000, 500);

select isnt((select agent_id from t_sixth), (select agent_id from t_fifth),
  'a revoked agent another user approved is not revived; a new one is created');

select is(
  (select revoked_at is not null from public.agents where id = (select agent_id from t_fifth)),
  true,
  'the unmatched revoked agent stays revoked');

-- Privileges ----------------------------------------------------------------

select ok(
  not has_function_privilege('authenticated',
    'public.approve_oauth_grant(uuid, text, text, text, text, text, text, integer, integer)',
    'execute'),
  'a browser cannot approve a grant');

select ok(
  not has_function_privilege('anon',
    'public.exchange_oauth_code(text, text, text, text, text)', 'execute')
  and not has_function_privilege('anon',
    'public.rotate_oauth_refresh_token(text, text, text)', 'execute'),
  'anon cannot exchange or rotate directly');

select ok(
  has_function_privilege('service_role',
    'public.rotate_oauth_refresh_token(text, text, text)', 'execute'),
  'service_role can rotate');

select * from finish();
rollback;
