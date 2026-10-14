-- Row-level security for oauth_grants.
--
-- No policies, so anon and authenticated can read and write nothing. Every
-- access goes through approve_oauth_grant, exchange_oauth_code, and
-- rotate_oauth_refresh_token on service_role. The dashboard shows OAuth agents
-- from agents and agent_credentials, and revokes them through agents.revoked_at,
-- which the token endpoint checks.

alter table public.oauth_grants enable row level security;
