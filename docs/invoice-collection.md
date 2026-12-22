# Hosted invoice collection

The public entry point is `/invoice-collection`. English, Norwegian Bokmål,
French, German and Spanish pages share a directory with the dashboard.
Each guide links to the vendor's instructions. An intake domain is only a
hint. The customer copies and confirms the complete address. An ordinary
email destination requires a six-digit code for automatic submission.

## Operation

A workspace owner or admin starts a date-bounded preview from
`/dashboard/invoices`. Preview reads selected inboxes only. Enabling
collection starts a new checkpoint. Historical results always require
manual export. Owners and admins on Business can review copies from
mailboxes they can access. Only the configuring person can change
settings or export to their connected storage.

The service checks the incoming inbox folder, including selected shared
mailboxes. It does not crawl archives or log into supplier sites. The
worker reopens the attachment by source reference and compares its
digest before preview or delivery. A changed or missing source cannot
be delivered. PDFs are parsed locally. JPEG and PNG attachments, scanned
PDFs, locked files and portal notices need review when recognized.
The web worker runs OCR locally on JPEG and PNG images and the first two
pages of scanned PDFs. New scans default to the dashboard language.
Users can choose multiple languages in the scan and collection dialogs.
English is always included alongside selected Norwegian Bokmål, Spanish,
French, Simplified Chinese, German, Portuguese, Japanese, Italian and
Korean models. Saved languages apply to scheduled jobs. A manual override
only affects that scan. Rescanning can update pending OCR results without
counting the same file again. OCR accepts inputs up to 6 MiB,
with a 13-megapixel image limit. When a
message has no suitable attachment, a labelled number, date, currency and
total can produce a review-only PDF summary. This is a reference copy.
Reopening it regenerates the PDF and checks its digest. The original
email stays in the mailbox. Both OCR and email summaries require manual
approval. Each source file is limited to 15 MiB. IMAP collection checks
the total message size before download. Above 22 MiB including encoding
and other attachments, a billing subject gets a review notice instead.
A ZIP contains at most
25 source files (50 MiB total) and a UTF-8 invoices.csv manifest.

The dashboard filters by UTC receipt month and searches the allowed
inboxes by sender name or address, invoice number, amount and filename.
Terms travel in a request header. Searches use decrypted fields in memory.
When three consecutive months each have one invoice from the same sender
within a five-day range, the unfiltered dashboard flags a possible gap
after the latest usual day plus three days. It checks this month and the
previous month, ignoring duplicate and skipped records. A gap only means
that the invoice is absent from collected documents. It triggers no mail.

An automatic match needs an unambiguous invoice identity, date, total,
currency, matching customer name, authenticated sender and permission to
send. A supplier list can narrow eligibility. It cannot remove those
checks. Exact copies are suppressed inside a workspace. A matching
supplier, category and document number with different bytes requires
review. An email submission does not prove that accounting software
accepted or posted a bill.

The scheduler checks for work every minute. Enabled collections normally
run every 15 minutes. Weekly batches become eligible on Monday at 00:00 UTC.
A configuration change or pause sends pending automatic files to review.
In-flight submissions may finish. Failed or interrupted exports never
retry automatically. Check the destination first, then retry manually.
Successful destinations recorded on a partially delivered document are
skipped on retry.

Plan allowances are defined in `apps/web/src/lib/invoices/limits.ts`.
Allowances reset at UTC month boundaries. Free preview files do not use
the paid allowance after an upgrade. There are no metered overage charges.
If a manual scan stops at the limit, repeat it after the allowance resets
or the plan changes. The continuous checkpoint stays behind unprocessed
mail so collection can catch up.

## Deployment order

1. Apply the invoice collection and invoice status migrations together.
   The existing Vault entries `app_base_url` and `dispatch_secret` must
   point to the same installation as the web worker. Verify the three
   invoice cron jobs exist.
2. Deploy the matching MCP server, then the web application. The private
   bridge uses the existing Supabase service role. The web app also uses
   its existing encryption key, dispatch secret, transactional email
   sender and cloud OAuth clients. Self-hosted MCP has no hosted collector.
3. In an isolated test workspace use synthetic invoices and controlled
   destinations. Check preview, two copies across mailboxes, company
   mismatch, a held mailbox, revoked send rights, a weekly pause and
   a disconnected cloud account. Confirm actual intake in each accounting
   destination, including any sender restrictions.
4. Validate classification on independently labelled, permissioned
   examples before making accuracy claims. Track false automatic matches
   separately from missed invoices and the rate sent to review. The
   synthetic regression suite does not establish a production precision
   rate.

## Monitoring and retention

`/admin/growth#invoices` shows anonymous landing actions by selected
region, preview and activation counts, paid adoption after a free preview,
destination usage, duplicate and review counts, delivery errors and
stalled collections. Landing clicks are events, not unique people.
The paid count is a current-plan observation, not attributed revenue.

Document details and destination configuration are encrypted. The collector
does not store attachment bytes. Document metadata and usage events expire
after 365 days. Disconnecting an inbox clears document records for it.
Customers should keep required accounting records at their destination.

## Local verification

Run `npm run test:invoices -w web`, `npm run test:invoices-ui -w web`
and `supabase test db supabase/tests/invoice_collection.sql` against
a local database with all migrations. The edge tests are in
`supabase/functions/mcp-server/invoice-collection.test.ts` and
`invoice-status.test.ts`.

## Release checks

OWED: 2026-12-15 — Review collection starts, documents found, duplicates, review queue, delivery failures and stalled scans in the private growth dashboard. Check for unconfirmed deliveries before retrying.

## Reviewing a scan

The dashboard reports messages checked, including messages rejected by the
filters. A message split over several pages counts once. The primary list
separates documents from possible duplicates, notices without files and
skipped results. Search and Activity keep the full history accessible.
A portal notice needs evidence of an invoice link or retrieval instructions.
Collection never follows the link.

A preview can refresh undelivered review items with the same source and
file hash. A missing company setting, a recovered identifier or an uncertain
currency still requires review. Suspected reissues do not use an allowance
slot until explicitly selected for delivery or ZIP in the scan month.
Exact byte copies remain excluded. Leave previous deliveries untouched.

OWED: 2026-12-16 — Check scan failures, review reasons, duplicate counts,
usage, and portal notices against the previous release. Audit amount and
currency accuracy on consented samples before easing review requirements.

OWED: 2026-12-17 — Check how often complete fields still require manual review and whether the document check prompt leads to successful reviews.

## Regional extraction checks

Use labelled fixtures from [EuroDocBench](https://github.com/sinceaihq/eurodocbench),
[Hyperbots](https://huggingface.co/datasets/hyperbots-inc/synthetic-invoice-extraction),
[the supplier test pack](https://github.com/SalorWorks/shopify-invoice-test-pack)
and [invoice2data](https://github.com/invoice-x/invoice2data/tree/master/tests/compare)
outside the checkout. Run digital PDFs through the local attachment extractor
and images through the dashboard OCR worker. Compare the identifier, issue
date, gross total and currency independently. Track withheld fields separately
from incorrect values and report generated layouts separately from vendor
fixtures. A matching field does not establish delivery eligibility.

Regional labels, reconstructed table columns and applied credits can produce
review suggestions. A bare dollar sign or kr does not establish currency.
Do not substitute a posting date or order date for a missing issue date.
A manual preview can refresh earlier OCR suggestions once after a parser
upgrade without recharging the same document. Delivered records stay closed.

OWED: 2026-12-18 — Check review rate by reason, duplicate usage, failed scans
and delivery errors after the regional parser update. Recheck ambiguous
currencies and OCR arithmetic on consented examples.

OWED: 2027-01-11 — Check Search Console impressions, clicks and queries for the
Norwegian Fiken and English Xero guides alongside aggregate invoice landing
views and signup clicks before considering more providers.

OWED: 2027-01-18 — Compare Search Console impressions, clicks and queries by
guide and language for the 14 provider pages. Review aggregate signup clicks
and check for overlap with the five invoice landing pages before adding more.

## Supplier routing and payment documents

Add up to 20 approved billing names alongside the primary company. Aliases
match the full billing name, ignoring case and whitespace and preserving
punctuation. A preview can use different names without changing a running
collector. Ambiguous customers and unverified senders still require review.

Each of up to 100 supplier rules selects document types and a subset of
configured destinations for an exact sender address. These types override
the general receipt, credit note and refund choices. Exclusions and trusted
sender checks still apply. Once any rules exist, unmatched senders cannot
deliver automatically. Manual sends show the effective destinations and
require separate confirmations for different routes.

Refund collection is off by default. Stripe refund PDFs use the refunded
amount, separate from the original payment. A bare dollar sign without a
known currency requires review. The collector pairs confident receipts
with invoices using an explicit invoice reference, sender, currency and
amount. Both scans count toward usage. Only the invoice is submitted for
a matching pair. If the receipt already went out, the invoice waits for
review. Older receipts without a stored reference need a new preview of
eligible pending documents. Sent documents are never rescanned.
