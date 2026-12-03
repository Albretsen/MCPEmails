-- ============================================================
-- scheduled_sends.retry_after: skip held rows until their hold ends
--
-- A scheduled send held by an outbound brake (the fan-out hold, the daily
-- send limit, a refusal pause) stays 'pending' with its original send_at. The
-- dispatcher takes the 50 oldest-due pending rows each minute, so on
-- 2026-12-03 one workspace's ~150 held rows filled every batch for hours: each
-- was decrypted, hashed and gated again every minute, other workspaces'
-- scheduled mail went out up to three hours late, and the CPU spent got the
-- worker killed (CPUTime) 27 times, stranding rows mid-dispatch as
-- "dispatch interrupted".
--
-- The dispatcher now writes the brake's retry time here when it defers a row,
-- and selects only rows with retry_after null or past. NULL means "due at
-- send_at", so every existing row keeps its behaviour.
--
-- Apply BEFORE deploying the mcp-server that selects this column.
-- ============================================================

ALTER TABLE public.scheduled_sends
  ADD COLUMN IF NOT EXISTS retry_after timestamptz;

COMMENT ON COLUMN public.scheduled_sends.retry_after IS
  'When a pending row deferred by an outbound brake may be tried again. NULL: '
  'due at send_at. Written by the mcp-server dispatcher only.';
