-- members: which users may act for which owners.
--
-- Many-to-many from the first migration. A user can belong to several owners
-- and an owner can have several users. Neither is true in the MVP, but the
-- shape is right so org support is a dropped constraint rather than a rewrite.
--
-- This table answers one question: may this user act for this owner? The
-- gateway never reads it, because agents authenticate as an owner directly.
--
-- No var_memb_ ID here. The primary key is (user_id, owner_id), which is
-- already unique and meaningful. A surrogate key would give the row a second
-- identity for no benefit.
--
-- role is text with a check constraint rather than an enum. Enum values cannot
-- be removed once created, and enums are a documented weak spot in schema
-- diffing. Changing this list is one generated migration.
--
-- The column is stored, not read. Every membership is admin until a second one
-- exists.
create table members (
  user_id uuid not null references users (id) on delete cascade,
  owner_id text not null references owners (id) on delete cascade,
  role text not null default 'admin' constraint members_role_valid check (role in ('admin', 'member')),
  created_at timestamptz not null default now(),
  primary key (user_id, owner_id)
);

-- MVP constraint: one membership per user.
--
-- Not because the table cannot hold more, but because a second membership
-- creates the active-org question. When a user publishes a service or mints a
-- key, which owner owns it? That needs an org switcher, an active owner on the
-- session, and a check on every mutation.
--
-- Drop this index to allow multiple memberships. Nothing else changes.
create unique index members_one_per_user_idx on members (user_id);

-- Reverse lookup: every user for a given owner.
create index members_owner_id_idx on members (owner_id);

comment on table members is 'Join table between users and owners. Authorization for humans runs through here.';

comment on index members_one_per_user_idx is 'MVP only. Drop this to enable multi-org membership. Requires an active-org picker first.';