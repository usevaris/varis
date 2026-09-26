-- join_waitlist: adds an email to private.waitlist.
--
-- Returns true when the email is new, false when it was already on the list.
-- The caller sends the acknowledgement email only on true, so each address
-- gets at most one, however many times the form is submitted with it. That
-- is also what keeps the form from being a way to mail a stranger repeatedly.
--
-- The format check is deliberately loose: something@something.something. The
-- acknowledgement email is the real test of an address; this only keeps out
-- obvious junk.
--
-- Security definer because it writes to private. Granted to service_role
-- only.
create function public.join_waitlist(arg_email text)
returns boolean
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  let_email text := lower(trim(arg_email));
  let_id bigint;
begin
  if let_email is null
    or char_length(let_email) > 254
    or let_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
  then
    raise exception 'invalid_email' using errcode = '22023';
  end if;

  insert into private.waitlist (email)
  values (let_email)
  on conflict (email) do nothing
  returning id into let_id;

  return let_id is not null;
end;
$$;

comment on function public.join_waitlist(text) is
  'Adds an email to private.waitlist. True if new, false if already listed.';
