-- supabase/schemas/helpers/service_content_hash.sql
--
-- The single definition of "what makes a service definition different".
--
-- Extracted because publish_service and update_service must agree exactly. If
-- they hashed the same service differently, an update would look like a change
-- to one and a no-op to the other, and `varis publish` would stop being
-- idempotent in a way that is very hard to see.
--
-- Takes price in CREDITS, not cents. update_service reads price_credits back
-- off the stored row, and converting it to cents just to hash it would be one
-- more place for the two paths to disagree.
--
-- instructions are hashed because agents act on them. nullif drops a missing
-- value out of concat_ws entirely, so a service with no instructions keeps
-- the hash it had before the column existed and doesn't report "updated".
--
-- method is hashed because switching GET and POST changes what the provider
-- receives. Adding it changed every stored hash once, so each existing service
-- reports "updated" on its next publish and "unchanged" after that.
--
-- NOTE: adopting this changes every existing content_hash, because the price
-- component now hashes as credits rather than cents. Each existing service
-- reports "updated" on its next publish and "unchanged" from then on. With
-- your current test data that is free.
create or replace function private.service_content_hash (
  arg_name text,
  arg_description text,
  arg_service_type text,
  arg_input_schema jsonb,
  arg_output_schema jsonb,
  arg_endpoint_url text,
  arg_price_credits integer,
  arg_version text,
  arg_status text,
  arg_category_slugs text[],
  arg_method text,
  arg_instructions text
)
returns text
language plpgsql
immutable
set search_path = public, extensions, pg_temp
as $$
declare
  let_sorted_slugs text[];
begin
  -- Sort so ['media','finance'] and ['finance','media'] hash the same.
  -- Without this, reordering a list reads as a change.
  select array_agg(s order by s) into let_sorted_slugs
  from unnest(coalesce(arg_category_slugs, array[]::text[])) as s;

  -- jsonb normalizes key order, so two schemas written in a different order
  -- hash identically. Array order INSIDE a schema is not normalized: a
  -- `required` list reordered by hand still reads as a change. That is a known
  -- false positive and it is cheaper than canonicalizing JSON Schema.
  return encode(
    digest(
      concat_ws(
        E'\n',
        trim(arg_name),
        coalesce(arg_description, ''),
        arg_service_type,
        arg_input_schema::text,
        arg_output_schema::text,
        arg_endpoint_url,
        arg_price_credits::text,
        arg_version,
        arg_status,
        array_to_string(coalesce(let_sorted_slugs, array[]::text[]), ','),
        arg_method,
        nullif(arg_instructions, '')
      ),
      'sha256'
    ),
    'hex'
  );
end;
$$;

comment on function private.service_content_hash is
  'Digest of the fields that define a service. Shared by publish_service and update_service so the two can never disagree.';