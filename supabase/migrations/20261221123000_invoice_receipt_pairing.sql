-- Only authenticated receipts with an explicit invoice reference need this
-- lookup. Store a workspace-scoped HMAC, never the supplier's raw reference.
alter table public.invoice_documents add column pairing_key text;
create index invoice_receipt_pairing on public.invoice_documents (workspace_id, pairing_key)
  where pairing_key is not null;
