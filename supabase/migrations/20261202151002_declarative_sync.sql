SET local check_function_bodies = off;

REVOKE ALL ON FUNCTION "public"."deliver_skill_update"(text, text, boolean) FROM "anon";

REVOKE ALL ON FUNCTION "public"."deliver_skill_update"(text, text, boolean) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."install_skill"(text, text, text[], uuid) FROM "anon";

REVOKE ALL ON FUNCTION "public"."install_skill"(text, text, text[], uuid) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."reverse_charge"(text, text, text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."reverse_charge"(text, text, text) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."skill_install_stats"(text, uuid, text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."skill_install_stats"(text, uuid, text) FROM "authenticated";
