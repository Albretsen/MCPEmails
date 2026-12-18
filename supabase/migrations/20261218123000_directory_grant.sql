-- A durable upper bound survives refresh rotation, receipt retention and
-- dashboard edits. No backfill: existing grants keep their original policy.
ALTER TABLE public.api_keys ADD COLUMN directory_grant uuid[],
  ADD CONSTRAINT directory_explicit_grant CHECK (
    directory_grant IS NULL OR (
      inbox_ids IS NOT NULL AND cardinality(inbox_ids) > 0 AND inbox_ids <@ directory_grant
    )
  );

-- Both authentication paths already read this service-only RPC by key hash.
CREATE OR REPLACE FUNCTION public.credential_inbox_scope_for_key(p_key_hash text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.credential_inbox_scope(k.workspace_id, k.created_by, k.inbox_ids)
         || jsonb_build_object('key_id', k.id)
         || CASE WHEN k.directory_grant IS NULL THEN '{}'::jsonb
                 ELSE jsonb_build_object('directory_grant', k.directory_grant) END
    FROM public.api_keys k
   WHERE k.key_hash = p_key_hash
     AND k.deleted_at IS NULL
     AND (k.expires_at IS NULL OR k.expires_at > now())
   LIMIT 1;
$$;

REVOKE EXECUTE ON FUNCTION public.credential_inbox_scope_for_key(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.credential_inbox_scope_for_key(text) TO service_role;

-- Keep disabled until the web and edge implementations are both deployed.
INSERT INTO public.oauth_clients
  (client_id, client_name, client_byline, redirect_uris, scopes_allowed, is_first_party, deactivated_at)
VALUES ('claude-directory-inbox', 'Claude', 'by Anthropic',
  ARRAY['https://claude.ai/api/mcp/auth_callback'],
  ARRAY['read:email','search:email','manage:drafts','send:email','delete:email','manage:folders'],
  false, now());
