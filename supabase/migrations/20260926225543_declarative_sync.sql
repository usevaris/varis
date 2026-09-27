ALTER TABLE "public"."service_categories"
  DROP CONSTRAINT "service_categories_slug_format";

ALTER TABLE "public"."service_categories"
  ALTER COLUMN "description" DROP NOT NULL;

ALTER TABLE "public"."service_categories"
  ADD CONSTRAINT "service_categories_slug_format" CHECK (((slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text) AND ((char_length(slug) >= 2) AND (char_length(slug) <= 32))));
