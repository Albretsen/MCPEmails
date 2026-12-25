// Why a draft was certainly not sent, in terms the phone can put into words.
//
// Two answers, because apps stay installed for years:
//   reason   one of the eleven words the first build with Drafts knows. That build
//            takes any other word for "may have been sent", so none is ever added.
//   detail   the exact cause (`code`), what can be done about it (`next`), the
//            address it is about, and, when it refused, the provider's own words with everything
//            private taken out. An app that doesn't know the code uses `reason`.
//
// Whether an email was sent is decided by the tool layer's error code alone. The
// error behind it only makes the explanation better, never the other way round.

import { OutboundRecipientRefusedError } from "../mcp-server/outbound-allowlist.ts";
import { GraphSendRefusedError } from "../mcp-server/outlook-graph.ts";
import { classifyProviderError } from "../mcp-server/provider-error.ts";
import { isOriginRefusalText } from "../mcp-server/relay-registry.ts";
import { PreTransmissionError } from "../mcp-server/send-stages.ts";
import {
  isContentRefusal,
  isRecipientAddressRejection,
  isSenderOwnershipRefusal,
  type RefusedStep,
  SmtpIpBlockedError,
  SmtpMessageTooLargeError,
  SmtpNotSentError,
} from "../mcp-server/smtp-client.ts";

export type Reason =
  | "role" | "mailbox" | "receive_only" | "reconnect" | "recipients" | "frozen" | "paused" | "limit" | "domain"
  | "provider" | "unavailable";
/** What helps: change the recipients or the email, wait, reconnect, or ask an admin, the mail provider or us. */
export type Next = "recipients" | "edit" | "later" | "reconnect" | "admin" | "provider" | "support";

const CAUSES = {
  role: ["role", "admin"],
  mailbox: ["mailbox", "admin"],
  receive_only: ["receive_only", "reconnect"],
  reconnect: ["reconnect", "reconnect"],
  recipients: ["recipients", "recipients"],
  /** The mail server refused this address. */
  recipient_refused: ["recipients", "recipients"],
  /** Staging only: the address is not on its allowlist. */
  recipient_not_allowed: ["recipients", "recipients"],
  frozen: ["frozen", "support"],
  paused: ["paused", "later"],
  limit: ["limit", "later"],
  domain: ["domain", "admin"],
  sender_refused: ["provider", "provider"],
  too_large: ["provider", "edit"],
  content_refused: ["provider", "edit"],
  /** The provider has stopped this account from sending. */
  account_blocked: ["provider", "provider"],
  mailbox_full: ["provider", "provider"],
  /** It turned away our connection, not the email. */
  connection_refused: ["provider", "support"],
  provider_refused: ["provider", "provider"],
  /** No connection, or none that lasted. */
  server_unreachable: ["unavailable", "later"],
  /** It answered, and said to try again later. */
  server_busy: ["unavailable", "later"],
  /** Our own database or checks. */
  our_side: ["unavailable", "later"],
} as const satisfies Record<string, readonly [Reason, Next]>;

export type Cause = keyof typeof CAUSES;
export type Detail = { code: Cause; next: Next; address?: string; said?: string };
export type Refused = { status: "refused"; reason: Reason; detail: Detail };

export function refused(code: Cause, more: { address?: string; said?: string } = {}): Refused {
  const [reason, next] = CAUSES[code];
  return {
    status: "refused",
    reason,
    detail: { code, next, ...(more.address ? { address: more.address } : {}), ...(more.said ? { said: more.said } : {}) },
  };
}

/** The tool layer's codes that mean, for certain, that nothing left the building. */
const CODES: Record<string, Cause> = {
  scope_denied: "role",
  mailbox_read_only: "mailbox",
  transport_not_configured: "receive_only",
  auth_failed: "reconnect",
  inbox_needs_reconnect: "reconnect",
  outlook_no_mailbox: "reconnect",
  invalid_recipient: "recipients",
  draft_has_no_recipients: "recipients",
  sends_frozen: "frozen",
  sends_paused_provider_refusals: "paused",
  daily_send_limit: "limit",
  quota_exceeded: "limit",
  recipient_rule_refused: "domain",
  recipient_rule_rehold: "domain",
  sender_identity_refused: "sender_refused",
  provider_content_refused: "content_refused",
  provider_ip_blocked: "connection_refused",
  recipient_rule_unavailable: "our_side",
  approval_unavailable: "our_side",
  idempotency_unavailable: "our_side",
  idempotency_failed: "our_side",
  // Without the error, all that is known is that the mailbox did not do its part.
  approved_draft_unreadable: "server_unreachable",
  provider_not_sent: "server_unreachable",
};

/**
 * The provider's words, short and with nothing private or clickable in them:
 * no address, link, host, IP, phone number, ticket id or markup. Undefined when
 * too little is left to mean anything.
 */
export function providerWords(text: string): string | undefined {
  const clean = text
    .replace(/[^\x20-\x7E]+/g, " ")
    // A bracketed or linked part goes as a whole, also when it was cut off.
    .replace(/<[^>]*>?/g, " ")
    .replace(/\S*(?::\/\/|www\.|@)\S*/gi, " ")
    .replace(/\b[245]\d\d\b[- ]?/g, " ")
    .replace(/#?\b[245]\.\d{1,3}\.\d{1,3}\b/g, " ")
    // Anything with a dot inside it is a host or an IP, and long mixed words are ids.
    .replace(/\S*[a-z0-9-]+\.[a-z0-9-]+\S*/gi, " ")
    .replace(/[+(]*\d[\d()+ -]{3,}\d/g, " ")
    .replace(/\S*(?=\S*\d)[A-Za-z0-9_=+/-]{8,}\S*/g, " ")
    .replace(/["`{}[\]\\|]+/g, " ")
    .replace(/\s+([.,;:!?])/g, "$1")
    .replace(/\s+/g, " ")
    .replace(/^[\s.,;:()-]+|[\s,;:(-]+$/g, "");
  if (clean.replace(/[^A-Za-z]/g, "").length < 8) return undefined;
  return clean.length <= 120 ? clean : clean.slice(0, 120).replace(/\s+\S*$/, "") + "...";
}

/** Our sender or account is what the server names, even where it answers a recipient. */
const ABOUT_ACCOUNT_RE =
  /\b(?:outgoing|outbound|sender|sending|submission|relay(?:ing)?|account|authenticat\w*|quota|limit|rate|spam|policy|suspend\w*|blocked)\b/i;

function fromStep({ step, address, code, text }: RefusedStep, ours: (address?: string) => string | undefined, from?: string): Refused {
  const said = providerWords(text);
  if (isOriginRefusalText(text)) return refused("connection_refused");
  if (code === 413) return refused("too_large");
  if (isSenderOwnershipRefusal({ code, text })) return refused("sender_refused", { address: from });
  if (isContentRefusal({ code, text })) return refused("content_refused");
  // A 4xx of a mail server passes. One over HTTP is a verdict on the request.
  if (step !== "message" && code < 500 && !isRecipientAddressRejection({ code, text, lines: [] })) return refused("server_busy");
  if (step === "recipient" && (isRecipientAddressRejection({ code, text, lines: [] }) || !ABOUT_ACCOUNT_RE.test(text))) {
    return refused("recipient_refused", { address: ours(address), said });
  }
  // Gmail: "Invalid To header", "Recipient address required".
  if (step === "message" && /recipient|\b(?:to|cc|bcc) header/i.test(text)) return refused("recipients");
  return refused("provider_refused", { said });
}

function fromMicrosoft({ status, code, graphMessage }: GraphSendRefusedError, from?: string): Refused {
  if (status === 413) return refused("too_large");
  switch (code) {
    case "ErrorInvalidRecipients":
      return refused("recipients");
    case "ErrorAccountSuspend":
    case "ErrorAccountDisabled":
    case "ErrorMessageSubmissionBlocked":
      return refused("account_blocked");
    case "ErrorSubmissionQuotaExceeded":
    case "ErrorExceededMessageLimit":
      return refused("limit");
    case "ErrorQuotaExceeded":
      return refused("mailbox_full");
    case "ErrorSendAsDenied":
      return refused("sender_refused", { address: from });
    case "ErrorMessageSizeExceeded":
      return refused("too_large");
    default:
      return refused("provider_refused", { said: providerWords(graphMessage) });
  }
}

/**
 * The refusal behind a failed send, or null when the code does not prove that
 * nothing was sent. `error` is what the send threw. `recipients` are the draft's
 * own: an address is only named when it is one of them.
 */
export function refusalOf(code: string | null, error?: unknown, recipients: readonly string[] = [], from?: string): Refused | null {
  const known = code && Object.hasOwn(CODES, code) ? CODES[code] : null;
  if (!known) return null;
  const ours = (address?: string) =>
    address && recipients.some((own) => own.toLowerCase() === address.toLowerCase()) ? address : undefined;
  if (known === "sender_refused") return refused(known, { address: from });
  if (code !== "provider_not_sent" && code !== "approved_draft_unreadable") return refused(known);
  if (error instanceof OutboundRecipientRefusedError) return refused("recipient_not_allowed", { address: ours(error.refused[0]) });
  if (error instanceof SmtpMessageTooLargeError) return refused("too_large");
  if (error instanceof SmtpIpBlockedError) return refused("connection_refused");
  if (error instanceof GraphSendRefusedError) return fromMicrosoft(error, from);
  if (error instanceof SmtpNotSentError) {
    if (error.refused) return fromStep(error.refused, ours, from);
    // The greeting, EHLO, STARTTLS or DATA was answered with something else than yes.
    const reply = /\bgot (\d{3}) ?([\s\S]*)$/.exec(error.message);
    if (!reply) return refused(isOriginRefusalText(error.message) ? "connection_refused" : "server_unreachable");
    const [, status, text] = reply;
    if (isOriginRefusalText(text)) return refused("connection_refused");
    return status.startsWith("4") ? refused("server_busy") : refused("provider_refused", { said: providerWords(text) });
  }
  // It failed before the send, while the draft was read or the sign-in renewed.
  if (error instanceof PreTransmissionError && classifyProviderError(error) === "unknown") return refused("our_side");
  return refused(known);
}
