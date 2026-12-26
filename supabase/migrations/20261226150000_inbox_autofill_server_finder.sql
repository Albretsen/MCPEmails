-- The server finder (apps/web/src/lib/email-providers/server-finder.ts) is the
-- last step of the lookups logged here, and gives the log two more sources:
--   cname   the domain's own DNS names a provider we know
--   probe   the domain's mail servers answered
-- It also makes people wait longer, so each row now says how long the answer
-- took. NULL when it was served from memory, and for every older row.

ALTER TABLE public.inbox_autofill_lookups
  ADD COLUMN IF NOT EXISTS took_ms integer CHECK (took_ms >= 0);

ALTER TABLE public.inbox_autofill_lookups
  DROP CONSTRAINT IF EXISTS inbox_autofill_lookups_source_check;
ALTER TABLE public.inbox_autofill_lookups
  ADD CONSTRAINT inbox_autofill_lookups_source_check
  CHECK (source IN ('table', 'srv', 'mx', 'ispdb', 'ispdb_mx', 'cname', 'probe', 'none', 'timeout'));
