-- ============================================================
-- MCPEmails - workspace AI instructions and the company signature
-- 20261201210000_workspace_instructions_and_company_signature
-- ============================================================
--
-- WHAT THIS ADDS
-- --------------
--   public.workspace_mail_settings (one row per workspace)
--     ai_instructions   standing instructions every member's AI follows on
--                       the workspace's company-wide mailboxes (MCPE-13).
--                       Per-inbox instructions (inboxes.ai_instructions) add
--                       to them.
--     signature_html /  one signature template for company-wide mailboxes
--     signature_text    (MCPE-15), with {name} {title} {phone} {email} filled
--                       in per sender. A mailbox's own signature overrides it.
--   public.inboxes.workspace_instructions_opt_in
--                       a PRIVATE mailbox follows the workspace instructions
--                       only when its owner turns this on. Company-wide
--                       mailboxes always follow them.
--   public.users.signature_title / signature_phone
--                       what {title} and {phone} become for this person.
--
-- WHO READS AND WRITES IT
--   workspace_mail_settings
--     write: PUT /api/workspaces/[id]/mail-settings, owner or admin only, on
--            the service-role client. The signature goes through the shared
--            allow-list sanitizer there (and again at send time). Members have
--            no write privilege: a direct PostgREST write would skip the
--            sanitizer and the role check.
--     read:  every member, through RLS (workspace_id in my_workspace_ids()),
--            and mcp-server (service role) in its own queries, so a missing
--            table only disables these features.
--   inboxes.workspace_instructions_opt_in
--     write: PATCH /api/inboxes/[id]/visibility, the mailbox's owner only.
--   users.signature_title / signature_phone
--     write: PATCH /api/user/profile, the user's own row (users_update_own).
--
-- Forward-only and idempotent.
-- ============================================================

-- ------------------------------------------------------------
-- 1. workspace_mail_settings
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.workspace_mail_settings (
  workspace_id     uuid PRIMARY KEY REFERENCES public.workspaces(id) ON DELETE CASCADE,
  ai_instructions  text,
  signature_html   text,
  signature_text   text,
  updated_at       timestamptz NOT NULL DEFAULT now(),
  updated_by       uuid REFERENCES public.users(id) ON DELETE SET NULL,
  CONSTRAINT workspace_mail_settings_ai_instructions_check CHECK (
    ai_instructions IS NULL
    OR (char_length(ai_instructions) BETWEEN 1 AND 2000
        AND ai_instructions = btrim(ai_instructions, E' \t\r\n'))
  ),
  CONSTRAINT workspace_mail_settings_signature_text_check CHECK (
    signature_text IS NULL OR char_length(signature_text) BETWEEN 1 AND 10000
  ),
  CONSTRAINT workspace_mail_settings_signature_html_check CHECK (
    signature_html IS NULL OR char_length(signature_html) BETWEEN 1 AND 50000
  )
);

COMMENT ON TABLE public.workspace_mail_settings IS
  'Workspace-wide AI instructions and company signature template for company-wide '
  'mailboxes. Written only by PUT /api/workspaces/[id]/mail-settings (owner/admin).';
COMMENT ON COLUMN public.workspace_mail_settings.ai_instructions IS
  'Instructions every member''s AI follows on company-wide mailboxes (and private ones '
  'whose owner opted in). Trimmed, at most 2000 characters; NULL = none.';
COMMENT ON COLUMN public.workspace_mail_settings.signature_html IS
  'Company signature template (sanitized HTML) with {name} {title} {phone} {email}. '
  'Used on company-wide mailboxes that have no signature of their own.';
COMMENT ON COLUMN public.workspace_mail_settings.signature_text IS
  'Plain-text company signature template, when it was written as plain text.';

ALTER TABLE public.workspace_mail_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS workspace_mail_settings_select_members ON public.workspace_mail_settings;
CREATE POLICY workspace_mail_settings_select_members
  ON public.workspace_mail_settings FOR SELECT
  TO authenticated
  USING (workspace_id = ANY(public.my_workspace_ids()));

REVOKE ALL ON public.workspace_mail_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.workspace_mail_settings TO authenticated;
GRANT ALL ON public.workspace_mail_settings TO service_role;

-- ------------------------------------------------------------
-- 2. inboxes.workspace_instructions_opt_in
-- ------------------------------------------------------------
ALTER TABLE public.inboxes
  ADD COLUMN IF NOT EXISTS workspace_instructions_opt_in boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.inboxes.workspace_instructions_opt_in IS
  'A private mailbox follows the workspace AI instructions only when its owner turns '
  'this on. Company-wide mailboxes always follow them. Written only by PATCH '
  '/api/inboxes/[id]/visibility.';

-- Column grants do not extend to new columns (20261016160200).
GRANT SELECT (workspace_instructions_opt_in) ON public.inboxes TO authenticated;

-- ------------------------------------------------------------
-- 3. users.signature_title / signature_phone
-- ------------------------------------------------------------
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS signature_title text,
  ADD COLUMN IF NOT EXISTS signature_phone text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.users'::regclass AND conname = 'users_signature_title_check'
  ) THEN
    ALTER TABLE public.users
      ADD CONSTRAINT users_signature_title_check
      CHECK (signature_title IS NULL OR char_length(signature_title) BETWEEN 1 AND 100);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.users'::regclass AND conname = 'users_signature_phone_check'
  ) THEN
    ALTER TABLE public.users
      ADD CONSTRAINT users_signature_phone_check
      CHECK (signature_phone IS NULL OR char_length(signature_phone) BETWEEN 1 AND 40);
  END IF;
END $$;

COMMENT ON COLUMN public.users.signature_title IS
  'Job title for the company signature ({title}). Set by the user in Settings > Profile.';
COMMENT ON COLUMN public.users.signature_phone IS
  'Phone number for the company signature ({phone}). Set by the user in Settings > Profile.';

-- ------------------------------------------------------------
-- 4. Audit: changes to these settings show in the Security view.
--    Built from the live constraint so a kind another migration added is kept
--    whatever order the two land in. The live definition is either
--    `kind = ANY (ARRAY['a'::text, ...])` (written as IN (...)) or, once
--    20261201190000_approval_request_links rebuilt it from an array value,
--    `kind = ANY ('{a,b}'::text[])`; both forms are read.
-- ------------------------------------------------------------
DO $$
DECLARE
  v_values text[];
BEGIN
  SELECT array_agg(DISTINCT v ORDER BY v) INTO v_values
  FROM (
    SELECT (regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g'))[1] AS v
    FROM   pg_constraint c
    WHERE  c.conrelid = 'public.workspace_audit_events'::regclass
      AND  c.conname = 'workspace_audit_events_kind_check'
    UNION
    SELECT btrim(unnest(string_to_array(m[1], ',')), ' "') AS v
    FROM   pg_constraint c,
           regexp_matches(pg_get_constraintdef(c.oid), '''\{([^}]*)\}''', 'g') AS m
    WHERE  c.conrelid = 'public.workspace_audit_events'::regclass
      AND  c.conname = 'workspace_audit_events_kind_check'
    UNION
    SELECT 'mail_settings_changed'
  ) s;
  ALTER TABLE public.workspace_audit_events DROP CONSTRAINT IF EXISTS workspace_audit_events_kind_check;
  EXECUTE format(
    'ALTER TABLE public.workspace_audit_events ADD CONSTRAINT workspace_audit_events_kind_check CHECK (kind = ANY (%L::text[]))',
    v_values
  );
END
$$;
