-- ============================================================
-- MCPEmails: download objects for the MCP files extension
-- 20261206180000_attachment_downloads
-- ============================================================
--
-- When a tools/call declares the `io.modelcontextprotocol/files` download
-- capability, email_attachment / email_original put the file here and return
-- a signed URL (about an hour) in the result's `_meta` instead of inline
-- base64. supabase/functions/mcp-server/files-downloads.ts is the only user.
--
-- PRIVATE, with no storage.objects policies: the service role writes, signed
-- URLs read. 25 MB per object, the largest single attachment the server
-- returns. Objects older than two hours are removed by the server the next
-- time the same workspace downloads a file.
--
-- Idempotent.
-- ============================================================

insert into storage.buckets (id, name, public, file_size_limit)
values ('attachment-downloads', 'attachment-downloads', false, 26214400)
on conflict (id) do update set public = false, file_size_limit = 26214400;
