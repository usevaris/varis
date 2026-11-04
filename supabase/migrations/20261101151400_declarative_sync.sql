SET local check_function_bodies = off;

REVOKE ALL ON FUNCTION "public"."finish_invocation"(text, text, text, integer, timestamp WITH time zone, timestamp WITH time zone, text, smallint, boolean, boolean) FROM "anon";

REVOKE ALL
  ON FUNCTION "public"."finish_invocation"(text, text, text, integer, timestamp WITH time zone, timestamp WITH time zone, text, smallint, boolean, boolean)
  FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."prune_invocation_data"() FROM "anon";

REVOKE ALL ON FUNCTION "public"."prune_invocation_data"() FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."read_invocation_output"(text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."read_invocation_output"(text) FROM "authenticated";
