-- waitlist: emails from the form on the marketing page.
--
-- In private, which the API does not expose, so no browser or API key reads
-- it. The only way in is public.join_waitlist, called by the page's server
-- action on service_role.
--
-- Emails are stored trimmed and lowercased, and unique, so a second sign-up
-- with the same address adds nothing and sends no second email.
create table private.waitlist (
  id bigint generated always as identity primary key,
  email text not null
    constraint waitlist_email_unique unique
    constraint waitlist_email_normalised check (email = lower(trim(email)))
    constraint waitlist_email_length check (char_length(email) between 3 and 254)
);

alter table private.waitlist enable row level security;

comment on table private.waitlist is
  'Waitlist sign-ups from the marketing page. Written only through public.join_waitlist.';
