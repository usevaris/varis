-- owners: the economic entity.
--
-- Holds the balance, the services, the agents, and the Stripe accounts. An
-- owner is Crunchbase, Deloitte, or one solo developer. The shape does not
-- change with size.
--
-- Everything in the system points at an owner, never at a user.
create table owners (
  id text primary key default private.generate_id('ownr') constraint owners_id_format check (id ~ '^var_ownr_[0-9A-Za-z]{14}$'),
  name text not null constraint owners_name_not_blank check (length(trim(name)) > 0),
  created_at timestamptz not null default now()
);

comment on table owners is 'The economic entity. Balance, services, agents, and Stripe accounts all hang off this.';