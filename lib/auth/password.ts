/**
 * Mirrors minimum_password_length in supabase/config.toml. Checked in the
 * settings form and the server action; Supabase enforces it again on update.
 */
export const MIN_PASSWORD_LENGTH = 6;
