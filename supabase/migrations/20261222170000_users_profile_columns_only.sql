-- ============================================================
-- MCPEmails: a signed-in user writes only their profile fields on
-- public.users. 20261222170000_users_profile_columns_only
--
-- WHY
--   users_update_own (20260524150000) limits an UPDATE to the user's own row
--   but not to any column, and Supabase's default grants give the browser
--   roles INSERT, UPDATE and DELETE on the whole table. Columns the server
--   relies on (email, sso_provider_id, the unsubscribe stamps) belong to the
--   server: the auth triggers, the service role and definer functions.
--   Triggers already guard two of them (marketing consent, deleted_at); this
--   states the rule once, for every column, including ones added later.
--
-- WHAT
--   Revoke every write on public.users from anon and authenticated, at table
--   and column level, then grant UPDATE on the four columns
--   PATCH /api/user/profile writes with the user's own session. SELECT and the
--   policies are unchanged. The guard triggers stay.
--
--   Every other writer is the service role (unsubscribe route, Resend webhook)
--   or a function owned by postgres (signup and email-sync triggers).
--
-- A new self-service column needs its own GRANT UPDATE (<column>).
-- ============================================================

BEGIN;

REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON public.users FROM PUBLIC, anon, authenticated;

-- A table-level REVOKE leaves column grants in place.
DO $$
DECLARE
  v_cols text;
BEGIN
  SELECT string_agg(quote_ident(attname), ', ')
    INTO v_cols
    FROM pg_attribute
   WHERE attrelid = 'public.users'::regclass AND attnum > 0 AND NOT attisdropped;
  EXECUTE format(
    'REVOKE INSERT (%1$s), UPDATE (%1$s), REFERENCES (%1$s) ON public.users FROM PUBLIC, anon, authenticated',
    v_cols);
END;
$$;

GRANT UPDATE (display_name, signature_title, signature_phone, updated_at)
  ON public.users TO authenticated;

COMMIT;
