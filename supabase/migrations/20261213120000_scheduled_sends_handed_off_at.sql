-- ============================================================
-- scheduled_sends.handed_off_at: did a dead dispatcher tick reach the provider?
--
-- A row stuck in 'sending' belongs to a tick that died, almost always a CPU
-- kill of the worker. Until now every such row was failed ("dispatch
-- interrupted; marked failed to avoid double-send"), because nobody could tell
-- whether the provider had it. On 2026-12-03 nine rows ended that way.
--
-- The dispatcher now writes this column right BEFORE it calls the provider. A
-- stale 'sending' row without it was provably never handed off and goes back
-- to 'pending'; one with it may have been sent and is failed as before. A
-- provable non-send that defers the row clears it again.
--
-- NULL on every existing row: nothing changes for them.
-- Apply BEFORE deploying the mcp-server that reads and writes this column.
-- ============================================================

ALTER TABLE public.scheduled_sends
  ADD COLUMN IF NOT EXISTS handed_off_at timestamptz;

COMMENT ON COLUMN public.scheduled_sends.handed_off_at IS
  'When the dispatcher handed this row to the mail provider (written just before '
  'the call). NULL: never handed off. Written by the mcp-server dispatcher only.';
