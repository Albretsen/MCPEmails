-- Read-only containment check. Run on staging after deployment and again at
-- least two hours later. The recent-write count is an indicator only. Check
-- actual signature and CDN expiry with Storage independently. Before any
-- future re-enable, review pending deliveries so stale events cannot replay.
-- No object paths, names, workspace identifiers, owners or URLs are returned.
-- An expired signature is not proof of deletion. Retain every object until
-- ownership and retention instructions have been independently verified.
WITH expected(bucket) AS (
  VALUES ('attachment-uploads'), ('attachment-downloads'), ('signature-assets')
)
SELECT expected.bucket,
       public._app_base_url() = 'https://staging.mcpemails.com' AS staging,
       b.public IS FALSE AS private_bucket,
       NOT EXISTS (SELECT FROM pg_policies WHERE schemaname = 'storage'
                     AND tablename = 'objects' AND policyname = 'Public read signature-assets') AS public_policy_removed,
       NOT EXISTS (SELECT FROM cron.job WHERE jobname = 'dispatch-inbox-watch' AND active) AS watcher_paused,
       (SELECT count(*) FROM public.attachment_uploads WHERE expires_at > now()) AS live_upload_slots,
       (SELECT count(*) FROM public.webhook_deliveries WHERE status = 'pending') AS pending_webhooks,
       (SELECT count(*) FROM public.webhook_deliveries
         WHERE status = 'pending' AND leased_until > now()) AS active_leases,
       NOT has_function_privilege('service_role', 'public.lease_inbox_watches(integer,integer)', 'EXECUTE')
       AND NOT has_function_privilege('service_role', 'public.webhook_enqueue_event(uuid,text,text[],integer)', 'EXECUTE')
       AND NOT has_function_privilege('service_role', 'public.lease_webhook_deliveries(integer,integer)', 'EXECUTE')
         AS watcher_roles_blocked,
       count(o.id) AS retained_objects,
       count(o.id) FILTER (WHERE greatest(o.created_at, o.updated_at) >= now() - interval '2 hours') AS recent_writes
  FROM expected
  LEFT JOIN storage.buckets b ON b.id = expected.bucket
  LEFT JOIN storage.objects o ON o.bucket_id = b.id
 GROUP BY expected.bucket, b.public
 ORDER BY expected.bucket;
