-- hash_secret: the only way a secret becomes storable.
--
-- Called at mint time to store the hash, and by the gateway on every request to
-- match an incoming bearer token. Both sides must use this same function, or
-- lookups silently miss.
--
-- immutable, so Postgres can use it inside an index expression and can cache
-- the result within a statement.
--
-- SHA-256 rather than bcrypt. Bcrypt is deliberately slow, which is correct for
-- passwords because humans pick weak ones and an attacker can guess. These
-- secrets are 40 random characters from a 62 character alphabet, so there is
-- nothing to guess, and a slow hash would tax every invocation on the hot path.

create function private.hash_secret(arg_secret text)
returns text
language sql
immutable
set search_path = extensions
as $$
  select encode(extensions.digest(arg_secret, 'sha256'), 'hex');
$$;

comment on function private.hash_secret(text) is
  'SHA-256 hex of a bearer token. Used at mint time and on every gateway request.';