-- Allow keyed cloud saves in the existing 24-hour retry ledger.
ALTER TABLE public.outbound_idempotency
  DROP CONSTRAINT IF EXISTS outbound_idempotency_operation_check;

ALTER TABLE public.outbound_idempotency
  ADD CONSTRAINT outbound_idempotency_operation_check
  CHECK (operation IN (
    -- Outbound delivery.
    'email_send',
    'email_reply',
    'email_forward',
    'draft_send',
    'schedule_create',
    -- Mailbox mutations.
    'email_move',
    'email_copy',
    'email_move_batch',
    'email_copy_batch',
    'email_delete',
    'email_delete_batch',
    'email_flag',
    'email_archive',
    'email_search_and_move',
    'email_search_and_delete',
    -- Draft writes.
    'draft_create',
    'draft_reply',
    'draft_update',
    'draft_delete',
    'email_save_to_cloud'
  ));
