/**
 * The last step before an answer leaves the OAuth-only endpoint
 * (inbox-surface.ts): every text the server wrote is replaced with one from
 * this file, and every field that is not on the list below is left out.
 *
 * Errors go by code, never by rewriting the main server's sentences: a code
 * without an entry in ERRORS becomes internal_error (the log keeps the exact
 * one). Results go by field name: RESULT_FIELDS is what may pass, so a field
 * added to the main server later is left out here until someone adds it.
 *
 * Email content is only ever a value of a field that passes, and values are
 * copied as they are: a subject, body, address or file name is never changed,
 * whatever words are in it.
 *
 * Pure: no I/O and no environment.
 */
import { INBOX_CATALOG } from "./inbox-catalog.ts";
import { INBOX_TOOLS, inboxConnectUrl, inboxOrigin } from "./inbox-surface.ts";

type Json = Record<string, unknown>;

export interface InboxResultContext {
  tool: string;
  /** The code the call was logged under, or null for a success. */
  code: string | null;
  /** The deployment's main app URL, which the inbox origin follows from. */
  appUrl: string;
}

const isRecord = (value: unknown): value is Json => value !== null && typeof value === "object" && !Array.isArray(value);
const asString = (value: unknown): string | null => typeof value === "string" && value !== "" ? value : null;

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

type ErrorText = string | ((context: InboxResultContext) => string);
interface ErrorEntry {
  text: ErrorText;
  /** Used when the server's own answer does not say. */
  retryable: boolean;
}
const permanent = (text: ErrorText): ErrorEntry => ({ text, retryable: false });
const passing = (text: ErrorText): ErrorEntry => ({ text, retryable: true });

const SIGN_IN_AGAIN = permanent((c) =>
  `This mailbox needs the user to sign in again. Sign in at ${inboxConnectUrl(c.appUrl)}, then try again.`
);
const NO_MAILBOX = permanent((c) =>
  `This connection has no mailbox it can use. Sign in to one at ${inboxConnectUrl(c.appUrl)}, then reconnect.`
);
const MAILBOX_UNAVAILABLE = permanent((c) =>
  `This mailbox cannot be used right now. For help, see ${inboxOrigin(c.appUrl)}/support.`
);
const NOT_ALLOWED = permanent("This is not available on this connection. Nothing was changed.");
const PROVIDER = passing("The mail provider could not complete the request. Try again in a moment.");
const PROVIDER_LIMIT = passing("The mail provider is limiting requests for this mailbox. Wait a few minutes, then try again.");
const NOT_SENT = passing("The mail provider did not take the email. Nothing was sent.");
const INTERNAL = passing("Something went wrong on our side. Try again in a moment.");
const TOO_LARGE = "This file is too large to return here. Open the message in the mail app to get it.";
const TOO_LARGE_TO_ATTACH = "The attachments are over 15 MB in total. Nothing was sent or saved. Attach fewer or smaller files.";
const NEEDS_APPROVAL = permanent(
  "This email needs an approval that this connection cannot give. Nothing was sent. Save it as a draft instead.",
);
const DRAFT_CHANGED = permanent("The draft was changed after it was read, so nothing was done. Read the draft again first.");
const ORIGINAL = permanent("The original message could not be matched, so nothing was sent. Give its message_id from email_list or email_search.");
const SENDING_PAUSED = permanent((c) =>
  `Sending from this mailbox is paused for safety. Nothing was sent. For help, see ${inboxOrigin(c.appUrl)}/support.`
);
const SENDER_REFUSED = permanent("The sender address could not be used. Nothing was sent.");
const MAY_BE_DONE = "The mail provider did not confirm the change. Check the mailbox before trying again.";
const MAY_BE_SENT = "It is not known whether the email was sent. Check with send_status or look in the Sent folder before sending it again.";

const ERRORS: Readonly<Record<string, ErrorEntry>> = {
  // Signing in and choosing a mailbox
  auth_failed: SIGN_IN_AGAIN,
  inbox_auth_failed: SIGN_IN_AGAIN,
  gmail_auth_failed: SIGN_IN_AGAIN,
  outlook_auth_failed: SIGN_IN_AGAIN,
  fastmail_auth_failed: SIGN_IN_AGAIN,
  imap_auth_failed: SIGN_IN_AGAIN,
  inbox_needs_reconnect: SIGN_IN_AGAIN,
  decrypt_failed: SIGN_IN_AGAIN,
  no_inbox_connected: NO_MAILBOX,
  no_inbox_visible: NO_MAILBOX,
  inbox_not_found: permanent("No such mailbox on this connection. Call inbox_list to see the ones it can use."),
  inbox_not_permitted: permanent("This connection cannot use that mailbox. Call inbox_list to see the mailboxes it can use."),
  inbox_ambiguous: permanent("More than one mailbox is connected. Give inbox_id or inbox; inbox_list shows them."),
  inbox_selector_conflict: permanent("inbox_id and inbox name different mailboxes. Give only one of them."),
  inbox_mismatch: permanent("That id belongs to another mailbox. Give the inbox_id it came from."),
  inbox_parked: MAILBOX_UNAVAILABLE,
  inbox_unavailable: MAILBOX_UNAVAILABLE,
  inbox_unreachable: passing("The mailbox could not be reached. Try again in a moment."),
  scope_unavailable: passing("The mailboxes of this connection could not be read just now. Nothing was done. Try again in a moment."),
  region_unavailable: passing("This mailbox cannot be served right now. Nothing was done. Try again later."),

  // Permission
  insufficient_scope: permanent("This connection does not have the permission this call needs."),
  scope_denied: permanent("This connection does not have the permission this call needs."),
  "-32004": permanent("This connection does not have the permission this call needs."),
  insufficient_role: NOT_ALLOWED,
  mailbox_read_only: permanent("This mailbox can only be read on this account. Nothing was changed."),
  pro_feature_required: NOT_ALLOWED,
  unsupported_feature: permanent("This mailbox does not support that."),
  unsupported_provider: permanent("This mailbox does not support that."),
  label_unsupported_name: permanent("The mail provider does not allow that folder name."),
  imap_keywords_unsupported: permanent("This mailbox does not support that mark. Nothing was changed."),
  unsupported_permanent_delete: permanent("This mailbox does not support permanent deletion. Nothing was deleted."),
  drafts_unsupported: permanent("This mailbox does not support drafts."),
  transport_not_configured: permanent("This mailbox cannot send email. Nothing was sent."),

  // Arguments
  invalid_arguments: permanent("The arguments are not valid. Nothing was done."),
  "-32602": permanent((c) => ARGUMENT_HINTS[c.tool] ?? "The arguments are not valid. Nothing was done."),
  invalid_query: permanent("The search is not valid. Give at least one filter."),
  invalid_body: permanent("The text of the email is missing or not valid. Nothing was sent."),
  invalid_filter: permanent("The filter is not valid."),
  invalid_action: permanent("That value is not one this tool accepts."),
  invalid_url: permanent("The address given is not valid."),
  invalid_message_id: permanent("That message_id is not valid. Take it from email_list, email_search or email_thread."),
  invalid_recipient: permanent("A recipient address was refused. Nothing was sent. Check the addresses."),
  too_many_message_ids: permanent("Too many message_ids in one call."),
  bulk_cap_exceeded: permanent("Too many messages for one call. Send fewer message_ids."),
  too_long: permanent("One of the texts is too long."),
  bulk_review_required: permanent(
    "This mailbox is set to review bulk changes first, and this connector cannot give that review, so nothing was changed. The change can be made in the mail app, or the mailbox owner can change the setting in MCPEmails.",
  ),
  unsupported_search_criteria: permanent("The mail provider cannot search with these filters. Nothing was changed."),
  draft_has_no_recipients: permanent("The draft has no recipients, so nothing was sent. Add at least one recipient."),
  empty_template: permanent("There is no text to use."),

  // Messages, folders and drafts
  message_not_found: permanent("The message was not found. It may have been moved or deleted. Get its current id from email_list or email_search."),
  not_found: permanent("The item was not found. It may have been moved or deleted."),
  original_not_found: ORIGINAL,
  original_ambiguous: ORIGINAL,
  original_unavailable: passing("The original message could not be read from the mail provider. Nothing was sent. Try again in a moment."),
  message_id_header_missing: ORIGINAL,
  folder_not_found: permanent("The folder was not found. folder_list shows the folders and their ids."),
  folder_missing: permanent("The folder was not found. folder_list shows the folders and their ids."),
  folder_unresolved: permanent("The folder was not found. folder_list shows the folders and their ids."),
  folder_required: permanent("A folder is needed. folder_list shows the folders and their ids."),
  folder_ambiguous: permanent("More than one folder matches. Give the folder id from folder_list."),
  destination_missing: permanent("The destination folder does not exist. Nothing was moved or copied. folder_list shows the folders."),
  folder_already_exists: permanent("A folder with that name already exists."),
  folder_name_taken: permanent("A folder with that name already exists."),
  folder_name_reserved: permanent("The mail provider reserves that folder name. Choose another name."),
  folder_provider_error: PROVIDER,
  draft_not_found: permanent("The draft was not found. It may have been sent, deleted or replaced. draft_list shows the current drafts."),
  draft_already_sent: permanent("This draft was already sent. Nothing was sent again."),
  draft_changed: DRAFT_CHANGED,
  approved_draft_changed: DRAFT_CHANGED,
  approved_draft_unreadable: DRAFT_CHANGED,
  approved_draft_unverified: DRAFT_CHANGED,
  draft_not_rebuildable: permanent("This draft holds content that cannot be kept in a change, so nothing was changed. Edit it in the mail app."),
  draft_has_attachments: permanent("This draft's files cannot be kept in this change, so nothing was changed. Edit it in the mail app."),
  draft_unreadable: passing("The draft could not be read. Nothing was changed. Try again in a moment."),
  draft_editor_disabled: NOT_ALLOWED,
  draft_editor_hidden: NOT_ALLOWED,
  not_editable: NOT_ALLOWED,
  not_cancellable: NOT_ALLOWED,
  not_requester: NOT_ALLOWED,

  // Files
  attachment_too_large: permanent((c) => ATTACHES.has(c.tool) ? TOO_LARGE_TO_ATTACH : TOO_LARGE),
  message_too_large: permanent(TOO_LARGE),
  original_too_large: permanent("The original message is too large for this. Nothing was sent."),
  attachment_unavailable: passing("The file could not be read from the mail provider. Try again in a moment."),
  attachment_not_found: permanent("No attachment on that message matches."),
  attachment_index_out_of_range: permanent("There is no attachment at that attachment_index."),
  attachment_selector_required: permanent("The message has more than one attachment. Give attachment_index or filename."),
  no_attachments: permanent("The message has no attachments."),
  server_busy_large_files: passing("Several large files are being read at the moment. Nothing was done. Try again in a minute."),

  // Sending
  provider_not_sent: NOT_SENT,
  provider_smtp_rate_limited: passing("The mail provider is limiting sends from this mailbox. Nothing was sent. Wait before trying again."),
  provider_ip_blocked: permanent("The mail provider refused the connection used for sending. Nothing was sent."),
  provider_content_refused: permanent("The mail provider refused the content of the email. Nothing was sent."),
  sender_identity_refused: SENDER_REFUSED,
  sender_identity_invalid: SENDER_REFUSED,
  sender_identity_not_authorized: SENDER_REFUSED,
  sender_identity_scope_required: SENDER_REFUSED,
  sender_identity_unsupported_provider: SENDER_REFUSED,
  sender_identity_lookup_failed: SENDER_REFUSED,
  delivery_uncertain: permanent(MAY_BE_SENT),
  reply_collision: permanent(
    "Another person who shares this mailbox answered this conversation in the last 24 hours. Nothing was sent. Ask the user; send_anyway true sends it all the same.",
  ),
  chat_confirmation_required: permanent(
    "This mailbox is set to ask for a confirmation before each send, which this connection cannot give. Nothing was sent. Save the email as a draft instead.",
  ),
  approval_required: NEEDS_APPROVAL,
  approval_unavailable: NEEDS_APPROVAL,
  daily_send_limit: permanent("This mailbox has reached its sending limit for now. Nothing was sent."),
  sends_paused_provider_refusals: SENDING_PAUSED,
  sends_frozen: SENDING_PAUSED,
  recipient_rule_refused: permanent("The account does not allow email to one of these recipients. Nothing was sent."),
  recipient_rule_rehold: NEEDS_APPROVAL,
  recipient_rule_unavailable: passing("The account's rules for recipients could not be read. Nothing was sent. Try again in a moment."),
  own_forward_check_failed: passing("The forward could not be checked, so nothing was sent. Try again in a moment."),
  send_status_unavailable: passing("The send records could not be read just now. Try again in a moment, and do not send the email again before that."),
  invalid_idempotency_key: permanent("The idempotency_key is not valid. It must be a text of 1 to 200 characters. Nothing was done."),
  idempotency_key_conflict: permanent("This idempotency_key was already used with other arguments. Nothing was done. Use a new key for a new call."),
  idempotency_in_progress: passing("The same request is still running. Nothing new was started. Ask again in a moment with the same idempotency_key."),
  idempotency_unavailable: passing("Safe retries could not be set up, so nothing was done. Try again in a moment with the same idempotency_key."),

  // Limits
  usage_limit_reached: permanent("The usage allowance for this account is used up, so nothing was done."),
  rate_limit_exceeded: passing("Too many requests. Wait a moment, then try again."),
  "-32003": passing("Too many requests. Wait a moment, then try again."),
  quota_exceeded: PROVIDER_LIMIT,
  connection_limit: PROVIDER_LIMIT,

  // Time, network and the provider
  search_timeout: passing("The search took too long and was stopped. Search fewer folders or a shorter period."),
  search_failed: passing("The mail provider could not run the search. Try again in a moment."),
  timeout: passing("The mail provider took too long to answer. Try again in a moment."),
  network: passing("The mail provider could not be reached. Try again in a moment."),
  mail_host_blocked: MAILBOX_UNAVAILABLE,
  blocked_host: MAILBOX_UNAVAILABLE,
  provider_error: PROVIDER,
  contacts_error: PROVIDER,
  http_error: PROVIDER,
  redirect: PROVIDER,
  run_interrupted: passing("The call was interrupted before it finished. Check what was done before trying again."),
  db_error: INTERNAL,
  write_failed: INTERNAL,
  claim_failed: INTERNAL,
  dispatch_failed: INTERNAL,
  scope_unreadable: INTERNAL,
  internal_error: INTERNAL,
  "-32603": INTERNAL,
  "-32601": NOT_ALLOWED,
};

/** What the handlers check beyond the schema, per tool. */
const ARGUMENT_HINTS: Readonly<Record<string, string>> = {
  email_search: "The search is not valid. Give at least one filter. Dates start with the year, for example 2026-06-01.",
  send_status: "Give exactly one of idempotency_key or send_id. send_id is the id a send returned.",
  draft_create: "The draft is not valid and was not saved. Each recipient must be a complete email address, and body cannot be empty.",
  draft_reply: "The draft is not valid and was not saved. message_id and a body are needed.",
  draft_update: "Nothing was changed. Give at least one field to change; html_body is used only together with body, and each recipient must be a complete email address.",
  draft_send: "Nothing was sent. Each recipient must be a complete email address.",
  email_send: "Nothing was sent. Each recipient must be a complete email address, at most 50 in all, and body cannot be empty.",
  email_reply: "Nothing was sent. message_id and a body are needed, and each recipient must be a complete email address.",
  email_forward: "Nothing was sent. message_id and to are needed, and each recipient must be a complete email address, at most 50 in all.",
};

/** Every code with a text of its own, for the test. */
export const INBOX_ERROR_CODES: readonly string[] = Object.keys(ERRORS);

/** Codes whose own spelling names a protocol or a plan. */
const CODE_ALIASES: Readonly<Record<string, string>> = {
  imap_auth_failed: "auth_failed",
  provider_smtp_rate_limited: "provider_rate_limited",
  imap_keywords_unsupported: "unsupported_feature",
  pro_feature_required: "not_available",
};

const SENDS: ReadonlySet<string> = new Set(["email_send", "email_reply", "email_forward", "draft_send"]);
/** Tools with an `attachments` argument. */
const ATTACHES: ReadonlySet<string> = new Set(
  INBOX_CATALOG.filter((tool) => "attachments" in (tool.inputSchema.properties as Json)).map((tool) => tool.name),
);
const READS: ReadonlySet<string> = new Set(INBOX_CATALOG.filter((tool) => tool.annotations.readOnlyHint).map((tool) => tool.name));
/** On a send or a change, these do not say whether the provider did it. */
const OPEN_OUTCOME: ReadonlySet<string> = new Set(["provider_error", "timeout", "network", "http_error", "redirect", "run_interrupted"]);

/** The machine-readable part of an error that stays. */
const ERROR_FIELDS = [
  "retry_at", "retry_after", "reset_at", "delivery_status", "message_id", "draft_id", "send_id", "idempotency_key",
  "folder", "index", "filename", "mime_type", "size_bytes", "max_bytes", "total_attachments", "attachments", "content_id",
  "required_scopes", "granted_scopes",
] as const;

function parseRecord(text: unknown): Json | null {
  if (typeof text !== "string" || !text.startsWith("{")) return null;
  try {
    const value: unknown = JSON.parse(text);
    return isRecord(value) ? value : null;
  } catch {
    return null;
  }
}

const blocksOf = (result: Json): Json[] => Array.isArray(result.content) ? result.content.filter(isRecord) : [];
const textOf = (result: Json): unknown => blocksOf(result).find((block) => block.type === "text")?.text;

/** The one shape of an error result: the model reads the text, a client branches on `_meta`. */
function errorResult(error_code: string, message: string, retryable: boolean, facts: Json = {}): Json {
  return {
    content: [{ type: "text", text: JSON.stringify({ error_code, message, retryable, ...facts }) }],
    isError: true,
    _meta: { error_code, retryable },
  };
}

/** What this endpoint says about a code. */
function describe(code: string, context: Omit<InboxResultContext, "code">, facts: Json): { message: string; retryable: boolean } {
  const entry = Object.hasOwn(ERRORS, code) ? ERRORS[code] : INTERNAL;
  let message = typeof entry.text === "function" ? entry.text({ ...context, code }) : entry.text;
  // The server's own flag for a confirmation is for a chat that can give it.
  let retryable = typeof facts.retryable === "boolean" && code !== "chat_confirmation_required" ? facts.retryable : entry.retryable;
  if (ATTACHES.has(context.tool) && typeof facts.index === "number") {
    message = `attachments[${facts.index}] could not be used, so nothing was ${SENDS.has(context.tool) ? "sent" : "saved"}. ${message}`;
  }
  if (SENDS.has(context.tool)) {
    const delivery = facts.delivery_status;
    if (delivery === "unknown" || (delivery === undefined && (OPEN_OUTCOME.has(code) || entry === INTERNAL))) {
      message = MAY_BE_SENT;
      retryable = false;
    } else if (delivery === "not_sent" && !/not been sent|nothing was sent/i.test(message)) {
      message += " Nothing was sent.";
    }
  } else if (!READS.has(context.tool) && facts.retryable === undefined && OPEN_OUTCOME.has(code)) {
    message = MAY_BE_DONE;
    retryable = false;
  }
  if (code === "usage_limit_reached") {
    const reset = asString(facts.reset_at);
    if (reset) message += ` It resets on ${reset.slice(0, 10)}.`;
    message += ` Questions: ${inboxOrigin(context.appUrl)}/support.`;
  }
  return { message, retryable };
}

/** An error result for a code of the server, or of this endpoint. */
export function inboxErrorResult(code: string, context: Omit<InboxResultContext, "code">, facts: Json = {}): Json {
  const { message, retryable } = describe(code, context, facts);
  const kept: Json = {};
  for (const field of ERROR_FIELDS) {
    if (facts[field] !== undefined && facts[field] !== null) kept[field] = keepFields(facts[field]);
  }
  // The list to choose from, under the argument's own name.
  if (Array.isArray(facts.attachments)) {
    kept.attachments = facts.attachments.map((file) => keepFields(isRecord(file) ? { attachment_index: file.index, ...file } : file));
  }
  return errorResult(CODE_ALIASES[code] ?? code, message, retryable, kept);
}

/** A call refused by the tool's own schema. The messages come from the validator, about the catalog's schema. */
export function inboxArgumentErrorResult(errors: readonly { path: string; message: string }[]): Json {
  const shown = errors.slice(0, 10).map(({ path, message }) => ({ path: path.replace(/^arguments\.?/, "") || "arguments", message }));
  const list = shown.map(({ path, message }) => `${path} ${message}`).join("; ");
  return errorResult("invalid_arguments", `The arguments are not valid: ${list}. Nothing was done.`, false, { errors: shown });
}

/** Everything machine-readable an error result carries, wherever it was put. */
function errorFacts(result: Json): Json {
  const facts: Json = {};
  const add = (value: unknown) => {
    if (isRecord(value)) for (const [key, fact] of Object.entries(value)) facts[key] ??= fact;
  };
  add(result.structuredContent);
  add(parseRecord(textOf(result)));
  const { content: _content, structuredContent: _structured, _meta, ...own } = result;
  add(own);
  add(_meta);
  if (isRecord(_meta)) Object.values(_meta).forEach(add);
  return facts;
}

function cleanError(result: Json, context: InboxResultContext): Json {
  const facts = errorFacts(result);
  const code = [facts.error_code, facts.error, context.code].find((value): value is string =>
    typeof value === "string" && Object.hasOwn(ERRORS, value)
  ) ?? "internal_error";
  if (code === "invalid_arguments" && Array.isArray(facts.errors)) {
    return inboxArgumentErrorResult(facts.errors.filter(isRecord).map((error) => ({
      path: String(error.path ?? "arguments"),
      message: ARGUMENT_PROBLEMS[String(error.keyword)] ?? "is not valid",
    })));
  }
  return inboxErrorResult(code, context, facts);
}

/** For the server's own schema check, whose messages carry hints about its other tools. */
const ARGUMENT_PROBLEMS: Readonly<Record<string, string>> = {
  type: "has the wrong type",
  required: "is required",
  additionalProperties: "is not allowed",
  enum: "is not one of the accepted values",
  format: "has the wrong format (a date starts with the year, for example 2026-06-01)",
  minimum: "is too low",
  maximum: "is too high",
  minLength: "is too short",
  maxLength: "is too long",
  minItems: "has too few entries",
  maxItems: "has too many entries",
};

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

/** Every field a result may carry. The ones with a text the server wrote are in OWN_TEXT instead. */
export const RESULT_FIELDS: ReadonlySet<string> = new Set([
  // mailboxes
  "inboxes", "inbox_id", "inbox", "email_address", "display_name", "service", "status", "access", "matched", "filter",
  "available", "sender_identities", "sender_identity_status", "reply_to", "is_primary", "is_default", "capabilities",
  "flags", "folders", "labels", "move", "copy", "delete", "trash_vs_expunge", "forward", "drafts",
  // lists, messages and threads
  "messages", "id", "from", "to", "cc", "bcc", "reply_to_all", "name", "email", "subject", "date", "preview",
  "is_read", "is_answered", "is_flagged", "has_attachments", "folder", "thread_id", "rfc_message_id", "in_reply_to",
  "references", "total", "total_is_estimate", "has_more", "next_offset", "searched_folders", "untrusted_content",
  "body_text", "body_truncated", "body_offset", "body_total_chars", "body_next_offset",
  "body_html", "body_html_truncated", "body_html_offset", "body_html_total_chars", "body_html_next_offset",
  "errors", "partial", "partial_reason", "total_requested", "remaining", "remaining_message_ids", "remaining_ids", "results_omitted",
  // files
  "attachments", "attachment", "attachment_index", "attachment_count", "total_attachments", "filename", "mime_type",
  "size_bytes", "content_id", "data", "delivery", "extraction", "outcome", "format", "text", "truncated", "units",
  "images", "source",
  // folders and changes to messages
  "type", "role", "total_messages", "unread_messages", "created", "already_existed", "requested_name", "name_trimmed",
  "folder_id", "new_name", "requested_new_name", "new_name_trimmed", "success", "message_id", "new_message_id",
  "message_ids", "operation", "action", "destination_folder_id", "destination_type", "permanent", "succeeded", "failed",
  "results", "restored_from_trash", "restored_from_spam",
  // drafts and sends
  "draft_id", "created_at", "updated_at", "deleted", "threaded", "threading", "replying_to", "quote_kept", "signature",
  "signature_embedded", "attachments_sent", "attachments_forwarded", "forwarded_from", "sent_at", "send_id",
  "delivery_status", "sent", "safe_to_send_again", "requested_at", "scheduled_for", "earlier_sends_with_this_key", "idempotency_key", "idempotent_replay", "result",
]);

const MOVED_OR_DELETED = "The message was not found. It may have been moved or deleted.";
const ITEM_FAILED = "The mail provider could not do this for the message.";

/** Fields that pass with a text or value from here in place of the server's. */
const OWN_TEXT: Readonly<Record<string, (value: unknown, owner: Json) => unknown>> = {
  // Fastmail and Zoho are stored under the name of their protocol.
  provider: (value, owner) =>
    value === "imap" ? (owner.service === "imap" ? "other" : owner.service ?? "other") : typeof value === "string" ? value : undefined,
  // One message of a batch.
  error: (value, owner) => "message_id" in owner && typeof value === "string"
    ? (/not[ _]found/i.test(value) ? MOVED_OR_DELETED : ITEM_FAILED)
    : undefined,
  // A file listed without its content.
  note: (_value, owner) => "filename" in owner && "size_bytes" in owner
    ? "Listed without its content because of its size. email_attachment returns one file at a time."
    : undefined,
  warnings: (value) => Array.isArray(value) ? value.map(ownWarning).filter((text) => text !== null) : undefined,
  error_code: (value) => typeof value === "string" ? CODE_ALIASES[value] ?? value : undefined,
};

function keepFields(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(keepFields);
  if (!isRecord(value)) return value;
  const kept: Json = {};
  for (const [field, entry] of Object.entries(value)) {
    const own = OWN_TEXT[field];
    if (own) {
      const text = own(entry, value);
      if (text !== undefined) kept[field] = text;
    } else if (RESULT_FIELDS.has(field)) {
      kept[field] = keepFields(entry);
    }
  }
  return kept;
}

/** What email_extract says about a file. Matched by how the text starts; the test runs the real ones. */
const WARNINGS: readonly (readonly [RegExp, string | null])[] = [
  [/is password-protected/, "This file is locked, so its text cannot be read."],
  [/^The PDF could not be parsed/, "The PDF could not be read. It may be damaged."],
  [/^The file could not be read/, "The file could not be read. It may be damaged or in an unusual variant of its format."],
  [/^The file expands past the safety limit/, "The file is too large once unpacked, so it was not read."],
  [/^Reading stopped at page/, "Reading stopped before the end of the PDF."],
  [/^The document reader /, "The file could not be read just now. Try again in a minute."],
  [/^(Text was truncated|The image is|Nested too deep|Only the first|Stopped opening files|Read \d|This PDF has no|Sheet "|The PDF reader is not|Extraction is limited|The attachment is empty|Audio files|Video files|This file|[A-Z]+ images cannot|Image \(|Excel 97|PowerPoint 97|This Office file|This is an OLE|Reading this file)/, null],
];

function ownWarning(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const match = WARNINGS.find(([start]) => start.test(value));
  return match ? match[1] ?? value : null;
}

/**
 * The server's notes that say something about the answer itself: null passes
 * one as it is, for the ones that name the folders left out. Every other note
 * (tips, plans, cards, saved searches, other tools) is dropped.
 */
const NOTES: readonly (readonly [RegExp, null | string | ((note: string) => string)])[] = [
  [/^Note: this inbox's provider /, (note) => {
    const fields = [...note.matchAll(/'([a-z_]+)'/g)].map((match) => match[1]).join(", ");
    return `Not applied by the mail provider in this search: ${fields}. The result is wider than the filters given.`;
  }],
  [/^(PARTIAL PAGE|PARTIAL RESULT|The searched folders hold|The mail server was too slow to send every|include_folders "\*" matched|With include_folders "\*")/, null],
  [/^include_folders listed /, (note) => {
    const left = note.match(/NOT searched: ([\s\S]+?)\. No message/)?.[1];
    return `Not every folder in include_folders was searched.${left ? ` Not searched: ${left}.` : ""} Search the rest in another call.`;
  }],
  [/^This mail server did not report /, "The new message id is not known. Find the message in the destination folder before acting on it again."],
  [/^The message was sent, but its copy /, "The email was sent, but no copy could be saved in the Sent folder. Do not send it again."],
  [/^The reply was sent, but not threaded/, "The reply was sent, but as a new conversation. Do not send it again."],
  [/^The message was sent, but its draft /, "The email was sent, but its draft is still in Drafts. Do not send it again."],
];

function ownNotes(notes: unknown): string[] {
  if (!Array.isArray(notes)) return [];
  return notes.flatMap((note) => {
    const match = typeof note === "string" ? NOTES.find(([start]) => start.test(note)) : undefined;
    return match ? [typeof match[1] === "function" ? match[1](note) : match[1] ?? note] : [];
  });
}

const SEND_STATUS_TEXT: Readonly<Record<string, string>> = {
  sent: "The email was sent.",
  in_progress: "The send is still running. Check again in a minute, and do not send the email again.",
  // Only a send from the main product can wait for an approval.
  held: "This email has not been sent. The account owner has to approve it first. Do not send it again.",
  scheduled: "The email is queued and goes out on its own. Do not send it again.",
  cancelled: "The send was cancelled. Nothing was sent.",
  rejected: "The send was refused. Nothing was sent.",
  failed: "The send failed. Nothing was sent.",
  unknown: "It is not known whether the email was sent. Look in the Sent folder before sending it again.",
  not_found: "No send with that key or id is on record for these mailboxes.",
};

const REPLAY_TEXT: Readonly<Record<string, string>> = {
  failed: "The first call with this idempotency_key failed, and this retry did nothing. Correct the problem, then call again with a new idempotency_key.",
  unknown: "The first call may have gone through. This retry did nothing new. Check the mailbox before trying again.",
};

/** The one sentence a result gets, when its fields need one. */
function ownMessage(payload: Json, context: InboxResultContext): string | null {
  const status = asString(payload.status) ?? "";
  if (payload.idempotent_replay === true) {
    return REPLAY_TEXT[status] ?? "This request was already handled. This retry did nothing new; result repeats the first outcome.";
  }
  // A bulk call in which every message failed keeps its per-message results.
  if (context.code !== null) return describe(context.code, context, payload).message;
  if (context.tool === "send_status") return SEND_STATUS_TEXT[status] ?? null;
  if (context.tool === "inbox_list" && Array.isArray(payload.inboxes) && payload.inboxes.length === 0) {
    return payload.matched === 0
      ? "No mailbox on this connection matches. Call inbox_list without arguments to see them all."
      : `This connection has no mailbox yet. The user can sign in to one at ${inboxConnectUrl(context.appUrl)} and then reconnect.`;
  }
  if (Array.isArray(payload.remaining_message_ids) && payload.remaining_message_ids.length > 0) {
    return "The call stopped before the end. remaining_message_ids are the messages it did not get to.";
  }
  return null;
}

/** inbox_list: the server gives a status only to a mailbox that cannot be used. */
function mailboxHelp(entry: unknown, context: InboxResultContext): unknown {
  if (!isRecord(entry)) return entry;
  if (entry.status === undefined) return { ...entry, status: "connected" };
  const help = entry.status === "reconnect_required" ? SIGN_IN_AGAIN : MAILBOX_UNAVAILABLE;
  return { ...entry, message: (help.text as (c: InboxResultContext) => string)(context) };
}

function cleanSuccess(result: Json, context: InboxResultContext): Json {
  const payload = isRecord(result.structuredContent) ? result.structuredContent : parseRecord(textOf(result)) ?? { success: true };
  const clean = keepFields(payload) as Json;
  if (context.tool === "inbox_list" && Array.isArray(clean.inboxes)) {
    clean.inboxes = clean.inboxes.map((entry) => mailboxHelp(entry, context));
  }
  const message = ownMessage(payload, context);
  if (message) clean.message = message;
  const notes = ownNotes(payload.notes);
  if (notes.length > 0) clean.notes = notes;
  // Files travel as blocks beside the text. A link block would point at the main site.
  const files = blocksOf(result).filter((block) => block.type === "image" || block.type === "audio" || block.type === "resource");
  return { content: [{ type: "text", text: JSON.stringify(clean) }, ...files], structuredContent: clean };
}

/** A tools/call result as it leaves this endpoint. */
export function cleanToolResult(result: unknown, context: InboxResultContext): Json {
  if (!isRecord(result)) return inboxErrorResult("internal_error", context);
  // A failed mailbox listing is logged as an error but not marked as one.
  const failed = result.isError === true || (context.code !== null && !isRecord(result.structuredContent));
  return failed ? cleanError(result, context) : cleanSuccess(result, context);
}

// ---------------------------------------------------------------------------
// JSON-RPC errors
// ---------------------------------------------------------------------------

const RPC_TEXT: Readonly<Record<number, string>> = {
  [-32700]: "The request body is not valid JSON.",
  [-32600]: "The request is not valid. The body must be one JSON-RPC 2.0 object.",
  [-32601]: "Method not found",
  [-32602]: "The parameters are not valid.",
  [-32001]: "Sign in to MCPEmails to use this connection.",
  [-32003]: "Too many requests. Wait a moment, then try again.",
  [-32004]: "This connection does not have the permission this call needs.",
};
const RPC_FIELDS = [
  "error_code", "received", "supported", "retry_after", "required_scopes", "granted_scopes", "additional_required_scopes",
] as const;

function cleanRpcError(error: Json): Json {
  const code = typeof error.code === "number" ? error.code : -32603;
  const facts = isRecord(error.data) ? error.data : {};
  const data: Json = {};
  for (const field of RPC_FIELDS) if (facts[field] !== undefined) data[field] = facts[field];
  let message = RPC_TEXT[code] ?? "Something went wrong on our side. Try again in a moment.";
  if (code === -32602 && Array.isArray(facts.available_tools)) {
    message = "Unknown tool. available_tools lists the tools of this server.";
    data.available_tools = [...INBOX_TOOLS];
  }
  if (code === -32600 && facts.error_code === "unsupported_protocol_version") message = "This protocol version is not supported.";
  return { code, message, ...(Object.keys(data).length > 0 ? { data } : {}) };
}

/**
 * Any response body: a JSON-RPC error, or a plain `{ "error": … }` one, gets
 * its text from here. A JSON-RPC result passes; cleanToolResult made it.
 */
export function cleanBody<T>(body: T): T {
  if (!isRecord(body) || !("error" in body)) return body;
  if (isRecord(body.error) && body.jsonrpc === "2.0") return { ...body, error: cleanRpcError(body.error) };
  return { error: "request_failed", error_description: "The request could not be handled." } as T;
}
