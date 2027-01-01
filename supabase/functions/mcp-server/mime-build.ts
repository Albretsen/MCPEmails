// ---------------------------------------------------------------------------
// mime-build.ts — RFC 5322 / MIME SERIALIZATION for outgoing mail (Deno).
//
// Extracted verbatim from index.ts on 2026-08-30 so the BCC rules below can be
// unit-tested. Nothing here touches the network, the database or Deno.env: give
// it parameters, get a string back. Its counterpart is mime.ts, which PARSES
// incoming messages; this module WRITES outgoing ones.
//
// ── THE BCC RULE, WHICH IS THE WHOLE REASON THIS FILE EXISTS ───────────────
//
// A `Bcc:` header is written only when `includeBccHeader` is set, and the
// question that flag answers is not "is this a draft?" but "who removes the
// header before a To/Cc recipient sees it?". Getting it wrong in one direction
// silently drops the BCC recipients; in the other it leaks the BCC list to
// everyone on the To line. Both were live in production on 2026-08-30 — see
// the flag's own documentation for the per-provider answer and the tests in
// mime-build.test.ts for the assertions that hold it in place.
// ---------------------------------------------------------------------------

import { DRAFT_INFO_HEADER } from "./answered-flag.ts";
import { encodeBase64, encodeBase64Url } from "./fast-base64.ts";
import {
  headerSafeAddress,
  parseMailbox,
  splitAddressList,
  stripHeaderControls,
} from "./address-header.ts";

/**
 * Encode a UTF-8 text string as base64, split into 76-character lines per
 * MIME spec (RFC 2045). Used for text/plain and text/html body parts with
 * Content-Transfer-Encoding: base64.
 */
export function encodeTextAsBase64Lines(text: string): string {
  const b64 = encodeBase64(new TextEncoder().encode(text));
  return b64.match(/.{1,76}/g)?.join("\r\n") ?? b64;
}

/**
 * Encode a MIME header value containing non-ASCII characters using RFC 2047
 * encoded-word syntax: =?UTF-8?B?<base64>?=
 * ASCII-only values are returned unchanged.
 */
export function encodeMimeHeaderValue(value: string): string {
  // SECURITY: strip CR/LF (and other control chars) BEFORE the ASCII
  // fast-path. CR and LF are ASCII, so without this an attacker-controlled
  // value containing CRLF would be injected verbatim into MIME headers
  // (header injection → hidden Bcc:, header/body splitting). Collapse any
  // run of control characters into a single space.
  // deno-lint-ignore no-control-regex
  const sanitized = value.replace(/[\x00-\x1F\x7F]+/g, " ");
  // deno-lint-ignore no-control-regex
  if (/^[\x00-\x7F]*$/.test(sanitized)) {
    return sanitized;
  }
  return `=?UTF-8?B?${encodeBase64(new TextEncoder().encode(sanitized))}?=`;
}

/**
 * Characters allowed bare in an RFC 5322 `phrase`: atext plus the space that
 * separates atoms. Anything else (`,` `.` `(` `)` `:` `;` `"` `\` `@` `[` `]`
 * `<` `>`) is a special and forces a quoted-string. `=?` is excluded too so a
 * bare name can never be mistaken for an encoded-word.
 */
const BARE_PHRASE_RE = /^[A-Za-z0-9!#$%&'*+\-/=^_`{|}~ ]*$/;

/**
 * Longest base64 payload that keeps one encoded-word within RFC 2047's 75
 * character cap: 75 minus `=?UTF-8?B?` (10) minus `?=` (2) is 63, rounded down
 * to a multiple of 4. 60 base64 characters carry 45 bytes.
 */
const ENCODED_WORD_MAX_BYTES = 45;

/**
 * Encode a display name so it is valid in the `display-name` position of an
 * RFC 5322 mailbox (`From: <name> <address>`).
 *
 * `encodeMimeHeaderValue` is the wrong tool for that position: it passes ASCII
 * through verbatim, and an unquoted comma or period in a phrase is a special
 * that splits the mailbox list or trips strict parsers ("Albretsen, Asgeir"
 * reads as two mailboxes). Three shapes come out of here:
 *
 *   * plain atoms ("Acme Support")            -> bare, unchanged
 *   * ASCII with specials ("Bot (Prod)")     -> quoted-string, `"` and `\` escaped
 *   * anything non-ASCII ("Åsgeir Bjelland"), or any name containing "=?"
 *                                             -> RFC 2047 encoded-word(s), each
 *     at most 75 characters, never split inside a UTF-8 sequence
 *
 * Control characters (CR/LF included) are collapsed to a space first, so a
 * stored name can never inject a header. Not for Subject or parameter values;
 * those keep using encodeMimeHeaderValue.
 */
export function encodeMimeDisplayName(name: string): string {
  // deno-lint-ignore no-control-regex
  const sanitized = name.replace(/[\x00-\x1F\x7F]+/g, " ").trim();
  if (sanitized.length === 0) return "";
  // A name that itself looks like an encoded-word ("=?UTF-8?B?...?=" as
  // literal text, e.g. the once-decoded name of a hostile sender) is ENCODED,
  // not quoted (2026-10-16). Readers decode encoded-words inside quoted
  // strings too (mailers write them, clients decode them, and so does
  // address-header.ts for headers it reads), so a quoted literal lost one
  // layer of encoding on every draft_read / draft_update. Encoded, it decodes
  // back to exactly this literal, however often the draft is re-read.
  // deno-lint-ignore no-control-regex
  if (/^[\x00-\x7F]*$/.test(sanitized) && !sanitized.includes("=?")) {
    if (BARE_PHRASE_RE.test(sanitized)) return sanitized;
    return `"${sanitized.replace(/["\\]/g, (c) => `\\${c}`)}"`;
  }
  const words: string[] = [];
  const encoder = new TextEncoder();
  let chunk: number[] = [];
  for (const ch of sanitized) {
    const bytes = Array.from(encoder.encode(ch));
    if (chunk.length + bytes.length > ENCODED_WORD_MAX_BYTES) {
      words.push(encodedWord(chunk));
      chunk = [];
    }
    chunk.push(...bytes);
  }
  if (chunk.length > 0) words.push(encodedWord(chunk));
  return words.join(" ");
}

function encodedWord(bytes: number[]): string {
  return `=?UTF-8?B?${encodeBase64(Uint8Array.from(bytes))}?=`;
}

/**
 * Format one RFC 5322 mailbox: `name <address>` with the name encoded by
 * encodeMimeDisplayName, or the bare address when there is no name. The
 * address must already have passed isValidEmailAddress (no CR/LF, no `<>`).
 */
export function formatMailbox(name: string | null | undefined, address: string): string {
  const encoded = name ? encodeMimeDisplayName(name) : "";
  return encoded ? `${encoded} <${address}>` : address;
}

/**
 * Re-serialize address-header entries for writing.
 *
 * Each element may be one mailbox or a list, in any of the forms callers
 * hand in: our display form ("Åse Ødegård <a@x>", "\"Doe, Jane\" <j@x>"),
 * formatMailbox output (already RFC 2047-encoded), or a bare address. Each is
 * parsed STRUCTURALLY first (address-header.ts), then written back through
 * formatMailbox: the name through encodeMimeDisplayName, the address with
 * whitespace, control characters, `<>`, `,` and `;` removed. An encoded-word
 * is decoded only in an unquoted phrase (RFC 2047 §5), which makes this
 * idempotent on formatMailbox output and never decodes a quoted literal.
 * Elements without an address are dropped.
 */
export function headerAddressList(elements: readonly string[]): string[] {
  const out: string[] = [];
  for (const element of elements) {
    if (typeof element !== "string") continue;
    let mailboxes = splitAddressList(element).map((raw) => parseMailbox(raw, "unquoted"));
    // `Doe, Jane <j@x>` with the comma unquoted is one person, not a mailbox
    // "Doe" plus one "Jane": when a split yields a piece with no address in
    // it, the element is read as ONE mailbox whose name holds the comma.
    if (mailboxes.length > 1 && mailboxes.some((m) => !m.email.includes("@"))) {
      mailboxes = [parseMailbox(element, "unquoted")];
    }
    for (const mailbox of mailboxes) {
      const address = headerSafeAddress(mailbox.email);
      if (address) out.push(formatMailbox(mailbox.name, address));
    }
  }
  return out;
}

/** A free-text header value (msg-id lists) with every control-character run collapsed to a space. */
export function headerText(value: string): string {
  return stripHeaderControls(value).replace(/\s+/g, " ").trim();
}

/** The local token we put inside our own Message-ID: nothing that can end the msg-id or the line. */
function headerMsgIdToken(value: string): string {
  // deno-lint-ignore no-control-regex
  return value.replace(/[\x00-\x20\x7F<>]/g, "");
}

/**
 * Split base64 attachment data into 76-character lines per MIME spec.
 * Strips existing whitespace before re-chunking.
 */
export function chunkBase64(b64: string): string {
  const clean = /\s/.test(b64) ? b64.replace(/\s/g, "") : b64;
  // Slices joined once: a whole-string `match(/.{1,76}/g)` ran a regex over
  // every character of a multi-megabyte attachment (MCPE-34).
  const lines: string[] = [];
  for (let i = 0; i < clean.length; i += 76) lines.push(clean.slice(i, i + 76));
  return lines.join("\r\n");
}

export interface MimeMessageParams {
  /** "Display Name <email>" or just "email" */
  from: string;
  to: string[];
  cc?: string[];
  /**
   * BCC recipients. Written as a real `Bcc:` header ONLY when
   * `includeBccHeader` is set; see that flag for who may set it and why.
   */
  bcc?: string[];
  /**
   * When true, write a `Bcc:` header into the MIME.
   *
   * The question this flag answers is NOT "is this a draft?" — it is "who
   * removes the Bcc header before the message reaches a To/Cc recipient?".
   * There are exactly two acceptable answers, and each provider is one or the
   * other:
   *
   *   * WE remove it. SMTP submission (imapSmtpSend) carries BCC in the
   *     envelope — RCPT TO — so the header is redundant there and must not be
   *     transmitted. A stored IMAP draft still SETS the flag, because
   *     draft_send rebuilds its recipient list by re-parsing the stored MIME
   *     and the header is the only place the BCC survives; `stripBccHeader`
   *     then takes it back out of the copy that goes on the wire.
   *   * GOOGLE removes it. Gmail has no envelope to carry: `users.messages.send`
   *     and `users.drafts.send` both take `raw` and nothing else, and both are
   *     documented as sending "to the recipients in the To, Cc, and Bcc
   *     headers". The header IS the recipient channel, so omitting it does not
   *     make BCC private — it makes BCC not happen. Google's submission agent
   *     performs the RFC 5322 §3.6.3 removal, exactly as it does for drafts
   *     composed in Gmail's own web client, which store a Bcc header too.
   *
   * OUTLOOK is the Google case, on exactly one path. Composed sends, replies
   * and drafts never build MIME at all: Graph takes structured
   * `bccRecipients`. But a forward relays the original through Graph's MIME
   * sendMail (forward-relay.ts / transmitRawMessage), where, as with Gmail's
   * raw send, the headers ARE the recipient list and Exchange removes Bcc
   * before delivery — so forwardRelayMessage sets the flag for every provider
   * but SMTP. A forward too large for MIME sendMail skips MIME and goes through
   * createForward with `bccRecipients` (outlookForwardViaDraft).
   *
   * Do not set this flag for any new caller without answering the question
   * above for that caller's transport. Getting it wrong in one direction
   * silently drops the BCC recipients; in the other it leaks the BCC list to
   * everyone on the To line.
   */
  includeBccHeader?: boolean;
  subject: string;
  textBody: string;
  htmlBody?: string;
  attachments?: Array<{
    filename: string;
    mimeType: string;
    /** Standard base64-encoded binary data */
    data: string;
  }>;
  /**
   * Images the HTML body shows through `cid:` references (a signature logo,
   * see signature-images.ts). They ride in a multipart/related around the HTML
   * part. Each is written with a Content-ID and NO filename, deliberately: our
   * own readers (mime.ts, the Gmail part walk) list a part as an attachment
   * when it has a name, and an embedded logo is not one. Ignored without an
   * `htmlBody`, because nothing could reference them.
   */
  inlineImages?: Array<{
    /** Content-ID without angle brackets. */
    cid: string;
    mimeType: string;
    /** Standard base64-encoded binary data */
    data: string;
  }>;
  replyTo?: string;
  /** Pre-generated UUID (without angle brackets) used as Message-ID */
  messageId: string;
  /**
   * RFC 5322 Message-ID of the message being replied to.
   * Written as the `In-Reply-To` MIME header.
   */
  inReplyTo?: string;
  /**
   * Full RFC 5322 References header chain (existing refs + original message ID).
   * Written as the `References` MIME header.
   */
  references?: string;
  /**
   * Stored drafts only: Roundcube's X-Draft-Info value (answered-flag.ts). It
   * names a folder of the mailbox, so draftSendBytes strips it before a send.
   */
  draftInfo?: string;
}

/**
 * Write the HTML alternative: the text/html part alone, or, when the body
 * shows inline images, a multipart/related holding it and them.
 *
 * The related sits INSIDE the alternative (alternative[plain, related[html,
 * images]]), which is the shape Thunderbird, Outlook and Gmail write and the
 * one every client resolves `cid:` against.
 */
function pushHtmlPart(lines: string[], params: MimeMessageParams): void {
  const images = params.inlineImages ?? [];
  if (images.length === 0) {
    lines.push(`Content-Type: text/html; charset=UTF-8`);
    lines.push(`Content-Transfer-Encoding: base64`);
    lines.push("");
    lines.push(encodeTextAsBase64Lines(params.htmlBody!));
    return;
  }
  const relBoundary = `mcpe_rel_${crypto.randomUUID().replace(/-/g, "")}`;
  lines.push(`Content-Type: multipart/related; type="text/html"; boundary="${relBoundary}"`);
  lines.push("");
  lines.push(`--${relBoundary}`);
  lines.push(`Content-Type: text/html; charset=UTF-8`);
  lines.push(`Content-Transfer-Encoding: base64`);
  lines.push("");
  lines.push(encodeTextAsBase64Lines(params.htmlBody!));
  for (const image of images) {
    lines.push("");
    lines.push(`--${relBoundary}`);
    // Both values pass through encodeMimeHeaderValue for the same reason an
    // attachment's do: no CR/LF may reach a header line.
    lines.push(`Content-Type: ${encodeMimeHeaderValue(image.mimeType)}`);
    lines.push(`Content-Transfer-Encoding: base64`);
    lines.push(`Content-ID: <${encodeMimeHeaderValue(image.cid).replace(/[<>\s]/g, "")}>`);
    lines.push(`Content-Disposition: inline`);
    lines.push("");
    lines.push(chunkBase64(image.data));
  }
  lines.push("");
  lines.push(`--${relBoundary}--`);
}

/**
 * Build an RFC 5322 / MIME message string from the given parameters.
 *
 * Structure selection:
 *   - Plain text only, no attachments       → text/plain
 *   - Text + HTML, no attachments           → multipart/alternative
 *   - Text only + attachments               → multipart/mixed
 *   - Text + HTML + attachments             → multipart/mixed with nested
 *                                             multipart/alternative
 *   - `inlineImages` with an HTML body      → the text/html part becomes a
 *                                             multipart/related (see pushHtmlPart)
 *
 * Body content is base64-encoded (Content-Transfer-Encoding: base64) for
 * reliable UTF-8 transport. Attachment data passes through as-is — the caller
 * provides base64 data from the MCP tool arguments.
 *
 * SECURITY: a `Bcc:` header is written only when `includeBccHeader` is set, and
 * the rule for setting it is documented on the flag itself: it says who strips
 * the header before a To/Cc recipient sees it. On the SMTP path that is us
 * (the envelope carries BCC, and stripBccHeader removes the header from the
 * transmitted copy of a draft); on the Gmail path that is Google, whose
 * `raw`-only send APIs take their recipient list from this very header. It is
 * never set for Outlook, which takes structured `bccRecipients` instead.
 */
export function buildMimeMessage(params: MimeMessageParams): string {
  const boundary = `mcpe_${crypto.randomUUID().replace(/-/g, "")}`;
  const lines: string[] = [];

  // ── Required headers ──────────────────────────────────────────────────────
  // SECURITY (2026-10-16): no header value is written as given. Every address
  // field is re-serialized mailbox by mailbox (headerAddressList), and every
  // other value has its control characters collapsed (headerText), so nothing
  // a caller passes, whatever it was read from, can start a new header line.
  const to = headerAddressList(params.to);
  const cc = headerAddressList(params.cc ?? []);
  const bcc = headerAddressList(params.bcc ?? []);
  lines.push(`From: ${headerAddressList([params.from]).join(", ")}`);
  lines.push(`To: ${to.join(", ")}`);
  if (cc.length) lines.push(`Cc: ${cc.join(", ")}`);
  // Bcc is written ONLY for draft persistence (includeBccHeader). It is stripped
  // before transmission so To/Cc recipients never see BCC addresses.
  if (params.includeBccHeader && bcc.length) {
    lines.push(`Bcc: ${bcc.join(", ")}`);
  }
  lines.push(`Subject: ${encodeMimeHeaderValue(params.subject)}`);
  lines.push(`Date: ${new Date().toUTCString()}`);
  lines.push(`Message-ID: <${headerMsgIdToken(params.messageId)}@mcpemails.com>`);
  const replyTo = params.replyTo ? headerAddressList([params.replyTo]) : [];
  if (replyTo.length) lines.push(`Reply-To: ${replyTo.join(", ")}`);
  const inReplyTo = params.inReplyTo ? headerText(params.inReplyTo) : "";
  if (inReplyTo) lines.push(`In-Reply-To: ${inReplyTo}`);
  const draftInfo = params.draftInfo ? headerText(params.draftInfo) : "";
  if (draftInfo) lines.push(`${DRAFT_INFO_HEADER}: ${draftInfo}`);
  const references = params.references ? headerText(params.references) : "";
  if (references) lines.push(`References: ${references}`);

  const hasHtml = !!params.htmlBody;
  const hasAttachments = !!(params.attachments?.length);

  // Keep multipart headers unchanged. For simple text, put MIME-Version
  // after the content headers, matching the tested Fastmail submission.
  if (hasHtml || hasAttachments) lines.push(`MIME-Version: 1.0`);

  if (!hasHtml && !hasAttachments) {
    // ── Simple text/plain ─────────────────────────────────────────────────
    lines.push(`Content-Type: text/plain; charset=UTF-8`);
    lines.push(`Content-Transfer-Encoding: base64`);
    lines.push(`MIME-Version: 1.0`);
    lines.push("");
    lines.push(encodeTextAsBase64Lines(params.textBody));
  } else if (hasHtml && !hasAttachments) {
    // ── multipart/alternative (plain text + HTML, no attachments) ─────────
    lines.push(`Content-Type: multipart/alternative; boundary="${boundary}"`);
    lines.push("");
    lines.push(`--${boundary}`);
    lines.push(`Content-Type: text/plain; charset=UTF-8`);
    lines.push(`Content-Transfer-Encoding: base64`);
    lines.push("");
    lines.push(encodeTextAsBase64Lines(params.textBody));
    lines.push("");
    lines.push(`--${boundary}`);
    pushHtmlPart(lines, params);
    lines.push("");
    lines.push(`--${boundary}--`);
  } else {
    // ── multipart/mixed (body ± HTML alternative + attachments) ───────────
    lines.push(`Content-Type: multipart/mixed; boundary="${boundary}"`);
    lines.push("");

    if (hasHtml) {
      // Nested multipart/alternative for the body
      const altBoundary = `mcpe_alt_${crypto.randomUUID().replace(/-/g, "")}`;
      lines.push(`--${boundary}`);
      lines.push(
        `Content-Type: multipart/alternative; boundary="${altBoundary}"`,
      );
      lines.push("");
      lines.push(`--${altBoundary}`);
      lines.push(`Content-Type: text/plain; charset=UTF-8`);
      lines.push(`Content-Transfer-Encoding: base64`);
      lines.push("");
      lines.push(encodeTextAsBase64Lines(params.textBody));
      lines.push("");
      lines.push(`--${altBoundary}`);
      pushHtmlPart(lines, params);
      lines.push("");
      lines.push(`--${altBoundary}--`);
    } else {
      // Plain text body part only
      lines.push(`--${boundary}`);
      lines.push(`Content-Type: text/plain; charset=UTF-8`);
      lines.push(`Content-Transfer-Encoding: base64`);
      lines.push("");
      lines.push(encodeTextAsBase64Lines(params.textBody));
    }

    // Attachment parts
    for (const att of params.attachments ?? []) {
      lines.push("");
      lines.push(`--${boundary}`);
      lines.push(
        // SECURITY: att.mimeType previously interpolated raw — route it through
        // encodeMimeHeaderValue so CR/LF/control chars can't inject headers.
        `Content-Type: ${encodeMimeHeaderValue(att.mimeType)}; name="${encodeMimeHeaderValue(att.filename)}"`,
      );
      lines.push(
        `Content-Disposition: attachment; filename="${encodeMimeHeaderValue(att.filename)}"`,
      );
      lines.push(`Content-Transfer-Encoding: base64`);
      lines.push("");
      lines.push(chunkBase64(att.data));
    }

    lines.push("");
    lines.push(`--${boundary}--`);
  }

  return lines.join("\r\n");
}

/**
 * Convert an RFC 5322 MIME message string to base64url as required by the
 * Gmail API `messages.send` endpoint (the `raw` field).
 *
 * The message must already use \r\n line endings (per MIME spec).
 */
export function mimeMessageToBase64url(mimeText: string): string {
  // One pass (fast-base64.ts). The old Array.from(bytes).map(fromCharCode)
  // made one JS string per octet: for a 14 MB message, 14 million of them,
  // hundreds of MB of heap and seconds of CPU in the edge worker (MCPE-34).
  return encodeBase64Url(new TextEncoder().encode(mimeText));
}

/**
 * MIME for a draft that is being STORED, not sent.
 *
 * A draft may legitimately have no recipient yet (that is the whole point of a
 * draft), so an empty To list must produce a message with NO To header. Until
 * 2026-08-30 these paths passed `[inbox.email_address]` instead, which made a
 * recipientless draft look addressed to the account owner in the stored MIME
 * while draft_create still reported `"to": []`. draft_send then transmitted it,
 * and the mail arrived at the owner: nobody chose that recipient, the fallback
 * did. The recipient REQUIREMENT lives at send time (draftIsSendable), not
 * here.
 */
export function buildDraftMime(params: MimeMessageParams): string {
  const mime = buildMimeMessage(params);
  // buildMimeMessage always writes a To line; drop it when it is empty (also
  // when every entry given was dropped for having no address).
  return mime.replace(/^To:[ \t]*\r?\n/m, "");
}

/**
 * Remove every `Bcc:` header (including folded continuation lines) from a raw
 * RFC 5322 message, operating only on the header block (before the first blank
 * line). A persisted IMAP draft may legitimately contain a Bcc header (it's the
 * user's own copy), but the SENT copy MUST NOT — BCC may only affect the SMTP
 * envelope. The BCC addresses are read from the stored MIME for RCPT TO and
 * then this strips the header from the transmitted body.
 */
/**
 * The octets `draft_send` transmits (and files in Sent) for a stored IMAP
 * draft: the draft as it is in the mailbox, minus its Bcc header and the
 * X-Draft-Info header that is only for the mailbox (answered-flag.ts), dated at
 * send time (setDateHeader).
 *
 * `rawMime` is a byte string, one character per octet, as the IMAP reader
 * returns it. It goes back to bytes octet for octet. Sending the string
 * itself made the SMTP and APPEND writers UTF-8-encode it, so a draft another
 * mail client saved with 8bit content ("Ødegård" as C3 98 ...) went out with
 * every one of those octets doubled (C3 83 C2 98 ...): mojibake for the
 * recipient, and a body that no longer matched its declared charset.
 *
 * A string holding anything that is not an octet cannot have come from the
 * reader; it is encoded as text, which is what happened to every draft before.
 */
export function draftSendBytes(rawMime: string, sentAt: Date = new Date()): Uint8Array {
  const stripped = setDateHeader(stripHeader(stripBccHeader(rawMime), DRAFT_INFO_HEADER), sentAt);
  const bytes = new Uint8Array(stripped.length);
  for (let i = 0; i < stripped.length; i++) {
    const code = stripped.charCodeAt(i);
    if (code > 0xff) return new TextEncoder().encode(stripped);
    bytes[i] = code;
  }
  return bytes;
}

/**
 * Give the message its send time as its Date. A draft keeps the Date it was
 * saved with, and sending it unchanged (found 2026-10-26) dated the mail, and
 * its place in the recipient's inbox, to whenever the draft was written.
 * Only the Date header is touched: Message-ID, In-Reply-To and References stay
 * as they are, so threading is unchanged. A draft with no Date header is left
 * alone; the receiving server stamps one.
 */
export function setDateHeader(rawMime: string, sentAt: Date): string {
  const sep = rawMime.search(/\r?\n\r?\n/);
  if (sep === -1) return rawMime;
  const headerLines = rawMime.slice(0, sep).split(/\r?\n/);
  const rest = rawMime.slice(sep);
  const kept: string[] = [];
  let replaced = false;
  let skipping = false;
  for (const line of headerLines) {
    if (skipping && /^[ \t]/.test(line)) continue;
    skipping = false;
    if (/^date[ \t]*:/i.test(line)) {
      skipping = true;
      if (replaced) continue; // a second Date header goes too
      kept.push(`Date: ${sentAt.toUTCString()}`);
      replaced = true;
      continue;
    }
    kept.push(line);
  }
  if (!replaced) return rawMime;
  return kept.join("\r\n") + rest;
}

export function stripBccHeader(rawMime: string): string {
  return stripHeader(rawMime, "Bcc");
}

/** Remove every instance of one header, folded lines included. `name` is a plain field name. */
function stripHeader(rawMime: string, name: string): string {
  const field = new RegExp(`^${name}[ \\t]*:`, "i");
  // Split header block from body on the first blank line (CRLF or LF).
  const sep = rawMime.search(/\r?\n\r?\n/);
  if (sep === -1) return rawMime; // No body separator — treat whole thing as headers below.
  const headerEnd = sep;
  const headerBlock = rawMime.slice(0, headerEnd);
  const rest = rawMime.slice(headerEnd); // includes the leading blank-line separator

  const headerLines = headerBlock.split(/\r?\n/);
  const kept: string[] = [];
  let skipping = false;
  for (const line of headerLines) {
    const isContinuation = /^[ \t]/.test(line);
    if (skipping) {
      // Folded continuation of the dropped header — keep dropping it.
      if (isContinuation) continue;
      skipping = false;
    }
    if (field.test(line)) {
      skipping = true; // Drop this header line and any folded continuations.
      continue;
    }
    kept.push(line);
  }
  return kept.join("\r\n") + rest;
}
