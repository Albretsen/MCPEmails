-- ============================================================
-- MCPE-34: storage buckets follow the file-size ceilings in
-- supabase/functions/mcp-server/file-limits.ts.
--
--   attachment-uploads   = UPLOAD_MAX_BYTES (one upload_link file, 25 MB)
--   attachment-downloads = max(DOWNLOAD_MAX_BYTES, ORIGINAL_MAX_BYTES) (40 MB)
--
-- file-limits.test.ts checks these numbers against the module, so a change to
-- one without the other fails CI.
--
-- Idempotent.
-- ============================================================

update storage.buckets set file_size_limit = 26214400 where id = 'attachment-uploads';
update storage.buckets set file_size_limit = 41943040 where id = 'attachment-downloads';
