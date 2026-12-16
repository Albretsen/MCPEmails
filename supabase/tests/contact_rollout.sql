BEGIN;
SELECT plan(17);

SELECT is((SELECT count(*)::int FROM pg_class
    WHERE relnamespace = 'public'::regnamespace
      AND relname IN ('contact_rollout','address_book_connections','contact_reviews')
      AND relrowsecurity), 3, 'All contact tables exist with RLS enabled');
SELECT is_empty($$
  SELECT c.relname FROM pg_class c CROSS JOIN (VALUES ('anon'),('authenticated')) AS roles(r)
   WHERE c.relnamespace = 'public'::regnamespace
     AND c.relname IN ('contact_rollout','address_book_connections','contact_reviews')
     AND has_table_privilege(r,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
$$, 'Browser roles have no contact table privileges');
SELECT ok(has_table_privilege('service_role','public.contact_rollout','SELECT')
  AND NOT has_table_privilege('service_role','public.contact_rollout','INSERT,UPDATE,DELETE,TRUNCATE'),
  'The service reads policy but cannot change it');
SELECT is_empty($$
  SELECT rel, p FROM (VALUES ('public.address_book_connections'), ('public.contact_reviews')) AS tables(rel)
    CROSS JOIN (VALUES ('SELECT'), ('UPDATE'), ('INSERT'), ('DELETE')) AS privileges(p)
   WHERE NOT has_table_privilege('service_role',rel,p)
$$, 'Service may manage per-key grants and proposals');
SELECT is((SELECT count(*)::int FROM cron.job WHERE jobname = 'contact-expire-reviews'
  AND active AND schedule = '*/5 * * * *'), 1, 'One active cleanup job');

-- Exercise defaults even on a development database with a configured cohort.
DELETE FROM public.contact_rollout WHERE id;
INSERT INTO public.contact_rollout DEFAULT VALUES;
SELECT ok((SELECT NOT enabled AND NOT contact_writes AND NOT contact_imports
  AND workspace_ids = '{}'::uuid[] AND contact_providers = '{}'::text[]
  FROM public.contact_rollout WHERE id), 'Defaults permit no operations or workspaces');
SELECT throws_ok($$INSERT INTO public.contact_rollout (id) VALUES (false)$$,
  '23514', NULL, 'Only one policy row is possible');
SELECT throws_ok($$UPDATE public.contact_rollout SET contact_providers = ARRAY['unknown'] WHERE id$$,
  '23514', NULL, 'Unknown providers cannot be enabled');
UPDATE public.contact_rollout SET enabled = true, contact_writes = true, workspace_ids = NULL,
  contact_providers = ARRAY['graph','google','carddav'] WHERE id;
SELECT ok((SELECT workspace_ids IS NULL FROM public.contact_rollout WHERE id),
  'Operators can explicitly opt into all workspaces');

INSERT INTO auth.users (id, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
VALUES (md5('contact-owner')::uuid, 'contact-owner@example.invalid', '{"provider":"email"}', '{}', now(), now());
INSERT INTO public.workspaces (id, slug, display_name, owner_id, plan)
VALUES (md5('contact-workspace')::uuid, 'contact-review-test', 'Test contacts', md5('contact-owner')::uuid, 'personal');
INSERT INTO public.api_keys (id, workspace_id, created_by, name, key_prefix, key_hash, scopes)
VALUES (md5('contact-key')::uuid, md5('contact-workspace')::uuid, md5('contact-owner')::uuid,
        'Test contacts', 'mcpe_tst', 'contact-review-test-hash', ARRAY['manage:contacts']);
INSERT INTO public.address_book_connections (id, workspace_id, user_id, api_key_id, provider, label, secret)
VALUES (md5('contact-book')::uuid, md5('contact-workspace')::uuid, md5('contact-owner')::uuid,
        md5('contact-key')::uuid, 'vcf', 'Synthetic book', 'encrypted');
SELECT ok((SELECT NOT writes FROM public.address_book_connections WHERE id = md5('contact-book')::uuid),
  'Connections start read-only');
SELECT throws_ok($$UPDATE public.address_book_connections SET writes = true WHERE id = md5('contact-book')::uuid$$,
  '23514', NULL, 'Uploaded snapshots can never accept writes');
UPDATE public.address_book_connections SET provider = 'google', writes = true WHERE id = md5('contact-book')::uuid;
CREATE TEMP TABLE saved_revision AS SELECT grant_revision FROM public.address_book_connections WHERE id = md5('contact-book')::uuid;
INSERT INTO public.contact_reviews (connection_id, payload, approved)
VALUES (md5('contact-book')::uuid, 'encrypted', true);
UPDATE public.address_book_connections SET secret = 'rotated' WHERE id = md5('contact-book')::uuid;
SELECT ok(EXISTS (SELECT FROM public.contact_reviews WHERE connection_id = md5('contact-book')::uuid
  AND approved AND expires_at = now() + interval '10 minutes')
  AND EXISTS (SELECT FROM public.address_book_connections JOIN saved_revision USING(grant_revision)
    WHERE id = md5('contact-book')::uuid), 'Token refresh preserves revision and unexpired approvals');
UPDATE public.contact_rollout SET contact_writes = false WHERE id;
SELECT ok(NOT EXISTS (SELECT FROM public.contact_reviews WHERE connection_id = md5('contact-book')::uuid)
  AND NOT EXISTS (SELECT FROM public.address_book_connections JOIN saved_revision USING(grant_revision)
    WHERE id = md5('contact-book')::uuid), 'Pausing writes invalidates approvals and in-flight revisions');
UPDATE public.contact_rollout SET contact_writes = true WHERE id;
INSERT INTO public.contact_reviews (connection_id, payload) VALUES (md5('contact-book')::uuid, 'encrypted');
UPDATE public.address_book_connections SET writes = false WHERE id = md5('contact-book')::uuid;
SELECT is_empty($$SELECT FROM public.contact_reviews WHERE connection_id = md5('contact-book')::uuid$$,
  'Revoking a grant clears pending reviews');
UPDATE public.address_book_connections SET writes = true WHERE id = md5('contact-book')::uuid;
INSERT INTO public.contact_reviews (connection_id, payload) VALUES (md5('contact-book')::uuid, 'encrypted');
DELETE FROM public.api_keys WHERE id = md5('contact-key')::uuid;
SELECT ok(NOT EXISTS (SELECT FROM public.contact_reviews WHERE connection_id = md5('contact-book')::uuid)
  AND NOT EXISTS (SELECT FROM public.address_book_connections WHERE id = md5('contact-book')::uuid),
  'Key deletion cascades to credentials and reviews');
SELECT lives_ok($$
  INSERT INTO public.workspace_audit_events (workspace_id,actor_user_id,kind)
  SELECT md5('contact-workspace')::uuid, md5('contact-owner')::uuid, k
  FROM unnest(ARRAY['invite_sent','mail_settings_changed','address_book_connected','address_book_disconnected',
    'contact_approved','contact_rejected','contact_created','contact_updated','contact_deleted']) AS events(k)
$$, 'All contact audit kinds coexist with previous kinds');
SELECT throws_ok($$
  INSERT INTO public.workspace_audit_events (workspace_id,kind)
  VALUES (md5('contact-workspace')::uuid,'invalid_contact_event')
$$, '23514', NULL, 'The audit kind constraint still rejects unknown events');

SELECT * FROM finish();
ROLLBACK;
