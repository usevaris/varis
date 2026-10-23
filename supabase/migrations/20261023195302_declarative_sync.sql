SET local check_function_bodies = off;

REVOKE ALL ON FUNCTION "public"."admin_invocations_by_day"(uuid, integer) FROM "anon";

REVOKE ALL ON FUNCTION "public"."admin_invocations_by_day"(uuid, integer) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."admin_overview"(uuid) FROM "anon";

REVOKE ALL ON FUNCTION "public"."admin_overview"(uuid) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."admin_platform_position"(uuid, bigint) FROM "anon";

REVOKE ALL ON FUNCTION "public"."admin_platform_position"(uuid, bigint) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."admin_recent_signups"(uuid, integer) FROM "anon";

REVOKE ALL ON FUNCTION "public"."admin_recent_signups"(uuid, integer) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."admin_signups_by_week"(uuid, integer) FROM "anon";

REVOKE ALL ON FUNCTION "public"."admin_signups_by_week"(uuid, integer) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."admin_top_services"(uuid, integer, integer) FROM "anon";

REVOKE ALL ON FUNCTION "public"."admin_top_services"(uuid, integer, integer) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."is_platform_admin"(uuid) FROM "anon";

REVOKE ALL ON FUNCTION "public"."is_platform_admin"(uuid) FROM "authenticated";
