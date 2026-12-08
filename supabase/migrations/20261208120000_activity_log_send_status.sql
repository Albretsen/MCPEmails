-- MCPE-21: "did this send happen?" without risking a resend.
--
-- Every outbound MCP call (email_send, email_reply, email_forward, draft_send,
-- schedule_create) now gets a send_id, returned in its result. Its activity
-- row records that id, the provider message id the send produced, the HMAC of
-- its idempotency key (the same digest outbound_idempotency keeps, never the
-- key), and the approval or scheduled send it created. email_read
-- { action: "send_status" } answers from these columns; the Security page's
-- audit log shows and searches them. Ids only, never content.
--
-- activity_log is partitioned: columns and indexes on the parent reach every
-- partition. The indexes are partial, so rows of other tools cost nothing.

ALTER TABLE public.activity_log
  ADD COLUMN IF NOT EXISTS send_id uuid,
  ADD COLUMN IF NOT EXISTS message_id text,
  ADD COLUMN IF NOT EXISTS idempotency_key_digest text,
  ADD COLUMN IF NOT EXISTS approval_id uuid,
  ADD COLUMN IF NOT EXISTS scheduled_send_id uuid;

CREATE INDEX IF NOT EXISTS idx_activity_log_send_id
  ON public.activity_log (workspace_id, send_id)
  WHERE send_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_activity_log_idempotency_digest
  ON public.activity_log (workspace_id, idempotency_key_digest, created_at DESC)
  WHERE idempotency_key_digest IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_activity_log_message_id
  ON public.activity_log (workspace_id, message_id)
  WHERE message_id IS NOT NULL;

COMMENT ON COLUMN public.activity_log.send_id IS
  'MCPE-21: the id an outbound call returned as send_id. NULL for every other call.';
COMMENT ON COLUMN public.activity_log.idempotency_key_digest IS
  'HMAC of the call''s idempotency_key (as outbound_idempotency.key_digest), never the key.';
