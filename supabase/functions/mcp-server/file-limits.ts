// ---------------------------------------------------------------------------
// file-limits.ts - every file-size ceiling the product has, in one place.
//
// MCPE-34 (2026-12-06). Before this module the same numbers were spread over
// index.ts, imap-client.ts, attachment-uploads.ts, draft-attachments.ts,
// forward-relay.ts, mcp-app-drafts.ts and the card, and the tool descriptions
// repeated them as hand-typed "10 MB" and "25 MB" strings that could drift
// from the code. Every ceiling now lives here, the code imports it, and the
// descriptions print it with `formatMb`.
//
// How the numbers were chosen: the owner's rule is "as high as the system can
// reliably handle". The binding constraint is the edge isolate (256 MB of
// memory shared by every request the worker is serving, plus a per-worker CPU
// budget), so each ceiling below is the largest file the measured peak memory
// of its path fits with headroom, cross-checked against the provider's own
// limit where a provider is involved. The measurements and their dates are in
// the comment above each number.
//
// The draft card (apps/mcp-app) imports CARD_ATTACH_MAX_BYTES from here, so a
// change to this file means rebuilding the card:
//   cd apps/mcp-app && npm run build
// and committing the regenerated supabase/functions/mcp-server/ui/review-card.html.ts.
// ---------------------------------------------------------------------------

const MB = 1024 * 1024;

/**
 * One attachment downloaded on its own (email_read action: attachment), also
 * the ceiling for a file attached by reference ({ source_message_id,
 * attachment_index }) and the source of email_extract.
 *
 * Staging, 2026-12-06/07, IMAP (Migadu): before MCPE-34 a 25 MB download died
 * with "CPU Time exceeded". Now, one call on a fresh worker: 25 MB passes
 * every time; 30 and 35 MB pass alone (a fresh worker spends 1.1 s of its
 * ~2 s CPU on 25 MB, 1.57 s on 35 MB) but a 30 MB download right after a
 * 15 MB send on the same worker died of memory; 40 MB and up always do. The
 * result carries the base64 twice (about 2.7x the file), and garbage left by
 * earlier calls counts until V8 collects it, so 25 MB is the ceiling with
 * headroom. Raising it needs one base64 copy in the result, not two.
 */
export const DOWNLOAD_MAX_BYTES = 25 * MB;

/**
 * One complete message as .eml (email_read action: original).
 *
 * Staging, 2026-12-07: a 35.9 MB message downloads (2 of 2); a 39.4 MB one
 * succeeded once and died of memory twice on fresh workers (the .eml rides
 * base64 twice in the result, about 2.7x its size). 30 MB keeps headroom.
 */
export const ORIGINAL_MAX_BYTES = 30 * MB;

/**
 * What a forward relays byte for byte (forward-relay.ts). Nothing is
 * base64-encoded into a tool result, so it costs far less than an .eml
 * download: 35.9 MB and 39.4 MB originals forwarded fine on staging
 * (2026-12-07). The receiving side's limit still applies (Gmail 25 MB,
 * Microsoft 365 35 MB by default, IMAP/SMTP hosts their SMTP SIZE).
 */
export const FORWARD_MAX_BYTES = 40 * MB;

/**
 * The forward ceiling for a sending inbox's provider. 40 MB was measured on
 * IMAP/SMTP only. Gmail sends at most 25 MB per message, so a larger original
 * is refused before it is downloaded, as it was before MCPE-34. Outlook's
 * as_attachment forward stays at the old 25 MB until it is measured on a real
 * Outlook inbox (an inline Outlook forward is built by Graph and never read
 * here).
 */
export function forwardMaxBytesFor(provider: string): number {
  return provider === "imap" ? FORWARD_MAX_BYTES : 25 * MB;
}

/**
 * Per-file ceiling on the bulk `include_attachments: true` read path. A file
 * over this comes back as metadata with a note pointing at the single-file
 * download, so one read of a message full of files cannot encode them all at
 * once.
 */
export const BULK_INLINE_FILE_MAX_BYTES = 2 * MB;

/** Total attachment bytes one bulk read (or one read_batch) inlines. */
export const BULK_INLINE_TOTAL_MAX_BYTES = 10 * MB;

/**
 * Attachments on one outgoing message, all sources together (inline base64,
 * upload_link files, files attached by reference, the card).
 *
 * Staging, 2026-12-07, SMTP (Migadu), inline base64 (the heaviest form: the
 * file arrives as base64 in the request, then is built into MIME): 10, 12 and
 * 15 MB (twice) send; 20 and 25 MB die of memory before anything is sent.
 * The provider's own limit can be lower (PROVIDER_SEND_MAX_BYTES, and an
 * IMAP/SMTP host's SIZE); those refusals name the provider.
 */
export const SEND_MAX_BYTES = 15 * MB;

/** One upload_link file. A file can never be bigger than a whole message's worth. */
export const UPLOAD_MAX_BYTES = SEND_MAX_BYTES;

/**
 * Attachments a draft rebuild may carry over (draft update on providers that
 * rebuild the MIME). Unchanged from before MCPE-34 (not re-measured): the
 * files are already in the draft, so lowering it would refuse updates that
 * work today.
 */
export const DRAFT_REBUILD_MAX_BYTES = 25 * MB;

/** Files the card's editor save may add in one call (server side). */
export const EDITOR_ADD_MAX_BYTES = SEND_MAX_BYTES;

/**
 * What the draft card (apps/mcp-app) attaches in one save, decoded. Lower than
 * the server's EDITOR_ADD_MAX_BYTES because the bytes cross the HOST's message
 * channel as base64 first, and that channel's limit is the host's and not
 * measurable from here. Larger files go through upload_link.
 */
export const CARD_ATTACH_MAX_BYTES = 5 * MB;

/**
 * email_extract: the largest attachment whose text is extracted. Kept at
 * 10 MB on this branch because the extractors still run inside this worker,
 * on its ~2 s CPU budget. On staging the extractors run in their own function
 * (MCPE-35, attachment-extract) and this is DOWNLOAD_MAX_BYTES; raise it here
 * when that ships.
 */
export const EXTRACT_MAX_BYTES = 10 * MB;

/**
 * Raw IMAP literal ceiling (one FETCH body). An attachment travels base64
 * inside its message, a third larger plus line breaks and its siblings, so the
 * literal has to clear the largest downloadable attachment's message and the
 * largest .eml. Larger messages are refused while still on the wire.
 */
export const IMAP_MAX_LITERAL_BYTES = Math.max(
  ORIGINAL_MAX_BYTES,
  FORWARD_MAX_BYTES,
  Math.ceil(DOWNLOAD_MAX_BYTES * 1.4),
) + 2 * MB;

/**
 * The providers' own per-message ceilings on SEND, total message size after
 * encoding where the provider counts it that way. Used to say plainly what
 * the user gets when the provider, not MCPEmails, is the limit.
 *  - Gmail: 25 MB per message, attachments counted after encoding.
 *  - Outlook / Microsoft 365: 35 MB by default (tenant admins can change it).
 *  - IMAP/SMTP hosts: whatever the host's SMTP SIZE says; most are 25-50 MB.
 */
export const PROVIDER_SEND_MAX_BYTES = {
  gmail: 25 * MB,
  outlook: 35 * MB,
} as const;

/**
 * About how many MB of files fit in one Gmail message: base64 makes them a
 * third larger, plus line breaks and the body, inside Gmail's 25 MB.
 */
export const GMAIL_FILES_MAX_BYTES = Math.floor((PROVIDER_SEND_MAX_BYTES.gmail * 0.73) / MB) * MB;

/**
 * The sentence for a message the PROVIDER will not take, or null when it fits.
 * `encodedBytes` is the whole MIME message as it goes on the wire (attachments
 * already base64, so about a third over their file size).
 */
export function providerSendLimitMessage(
  provider: keyof typeof PROVIDER_SEND_MAX_BYTES,
  encodedBytes: number,
): string | null {
  const limit = PROVIDER_SEND_MAX_BYTES[provider];
  if (encodedBytes <= limit) return null;
  const name = provider === "gmail" ? "Gmail" : "Outlook";
  return (
    `${name} accepts messages up to ${formatMb(limit)} including encoding; this one is ` +
    `${formatMb(Math.ceil(encodedBytes / (MB / 10)) * (MB / 10))} once its attachments are encoded ` +
    `(files grow by about a third), so it was not sent. That is ${name}'s limit, not MCPEmails': ` +
    `send the files in more than one message, or share a link instead.`
  );
}

/**
 * "25 MB" style label for tool descriptions and messages. Whole megabytes
 * print without a decimal.
 */
export function formatMb(bytes: number): string {
  const mb = bytes / MB;
  return `${Number.isInteger(mb) ? mb : mb.toFixed(1)} MB`;
}
