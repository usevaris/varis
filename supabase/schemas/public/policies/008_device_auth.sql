-- Row-level security for the device flow tables.
--
-- No policies, so anon and authenticated can read and write nothing. Every
-- access goes through route handlers and server actions on service_role: the
-- CLI endpoints under /v1/cli, the approval page at usevaris.com/a/authorisation/device, and
-- token resolution. A browser session holding a device code hash or a token
-- hash has no use for either, and the approval page must not let a client
-- pick which user an approval belongs to.
--
-- A "signed-in machines" list in the dashboard, if it ships, adds a select
-- policy on device_tokens for user_id = auth.uid().

alter table public.device_authorisations enable row level security;

alter table public.device_tokens enable row level security;
