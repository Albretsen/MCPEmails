-- Run only in a disconnected restored cluster. Discard links to expired storage.
BEGIN;
DO $$
BEGIN
  IF current_setting('listen_addresses') <> '' OR current_setting('cron.launch_active_jobs') <> 'off' THEN
    RAISE EXCEPTION 'Restored cluster must be isolated';
  END IF;
END $$;
TRUNCATE public.attachment_uploads, public.download_links, storage.objects,
  storage.s3_multipart_uploads_parts, storage.s3_multipart_uploads;
COMMIT;
