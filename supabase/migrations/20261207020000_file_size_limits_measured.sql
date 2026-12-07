-- ============================================================
-- MCPE-34: the bucket limits at the ceilings staging measured
-- (supersedes the provisional values in 20261207010000).
--
--   attachment-uploads   = UPLOAD_MAX_BYTES (15 MB)
--   attachment-downloads = max(DOWNLOAD_MAX_BYTES, ORIGINAL_MAX_BYTES) (30 MB)
--
-- file-limits.test.ts checks the latest value against the module.
--
-- Idempotent.
-- ============================================================

update storage.buckets set file_size_limit = 15728640 where id = 'attachment-uploads';
update storage.buckets set file_size_limit = 31457280 where id = 'attachment-downloads';
