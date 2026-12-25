// Every way a phone send is certainly refused, and what the phone is told
// (../send-refusal.ts). Every name is invented.

import { assert, assertEquals } from "jsr:@std/assert@1";
import { OutboundRecipientRefusedError } from "../../mcp-server/outbound-allowlist.ts";
import { GraphSendRefusedError } from "../../mcp-server/outlook-graph.ts";
import { MessageBuildError, TargetUnresolvedError } from "../../mcp-server/send-stages.ts";
import {
  mailFromRefusal,
  rcptToRefusal,
  SmtpContentRefusedError,
  SmtpIpBlockedError,
  SmtpMessageTooLargeError,
  SmtpNotSentError,
  SmtpSenderRefusedError,
} from "../../mcp-server/smtp-client.ts";
import { type Cause, providerWords, refusalOf } from "../send-refusal.ts";

const NORA = "nora@example.com";
const ME = "me@example.org";
const reply = (code: number, text: string) => ({ code, text, lines: [text] });
const rcpt = (code: number, text: string, address = NORA) => rcptToRefusal(address, reply(code, text));
const graph = (code: string | null, status = 400) => new GraphSendRefusedError("Outlook send draft", status, code, "The request was refused.");

const NOT_SENT = "provider_not_sent";
/** The tool layer's code, what was thrown, then the reason for older apps, the cause, and the address it names. */
const CASES: [string, unknown, string, Cause, string?][] = [
  ["scope_denied", null, "role", "role"],
  ["mailbox_read_only", null, "mailbox", "mailbox"],
  ["transport_not_configured", null, "receive_only", "receive_only"],
  ["auth_failed", new Error("imap_auth_failed"), "reconnect", "reconnect"],
  ["inbox_needs_reconnect", null, "reconnect", "reconnect"],
  ["outlook_no_mailbox", null, "reconnect", "reconnect"],
  ["invalid_recipient", null, "recipients", "recipients"],
  ["draft_has_no_recipients", null, "recipients", "recipients"],
  ["sends_frozen", null, "frozen", "frozen"],
  ["sends_paused_provider_refusals", null, "paused", "paused"],
  ["daily_send_limit", null, "limit", "limit"],
  ["quota_exceeded", null, "limit", "limit"],
  ["recipient_rule_refused", null, "domain", "domain"],
  ["recipient_rule_rehold", null, "domain", "domain"],
  ["recipient_rule_unavailable", null, "unavailable", "our_side"],
  ["approval_unavailable", null, "unavailable", "our_side"],
  ["idempotency_unavailable", null, "unavailable", "our_side"],
  ["idempotency_failed", null, "unavailable", "our_side"],
  ["sender_identity_refused", new SmtpSenderRefusedError(`SMTP MAIL FROM <${ME}> refused: 553 not owned by user`), "provider", "sender_refused", ME],
  ["provider_content_refused", new SmtpContentRefusedError("SMTP: expected 250, got 550 5.7.1 Spam message rejected"), "provider", "content_refused"],
  ["provider_ip_blocked", new SmtpIpBlockedError(), "provider", "connection_refused"],
  ["approved_draft_unreadable", new Error("IMAP read timeout"), "unavailable", "server_unreachable"],
  [NOT_SENT, null, "unavailable", "server_unreachable"],
  // The recipient.
  [NOT_SENT, rcpt(550, "5.1.1 User unknown"), "recipients", "recipient_refused", NORA],
  [NOT_SENT, rcpt(550, "Recipient address rejected: account limit"), "provider", "provider_refused"],
  [NOT_SENT, rcpt(550, "No such mailbox here"), "recipients", "recipient_refused", NORA],
  [NOT_SENT, rcpt(550, "5.1.1 User unknown", "stranger@example.net"), "recipients", "recipient_refused"],
  [NOT_SENT, new OutboundRecipientRefusedError([NORA]), "recipients", "recipient_not_allowed", NORA],
  [NOT_SENT, graph("ErrorInvalidRecipients"), "recipients", "recipients"],
  // Answered at the recipient, but about the account or our connection.
  [NOT_SENT, rcpt(550, `Outgoing mail from <${ME}> blocked`), "provider", "provider_refused"],
  [NOT_SENT, rcpt(554, "5.7.1 Relay access denied"), "provider", "provider_refused"],
  [NOT_SENT, rcpt(550, "[ACR04] Amazon AWS IP 192.0.2.4 may not use this server"), "provider", "connection_refused"],
  [NOT_SENT, rcpt(451, "4.7.1 Greylisted, try later"), "unavailable", "server_busy"],
  // The sender.
  [NOT_SENT, mailFromRefusal(ME, reply(550, "5.7.1 Command rejected")), "provider", "provider_refused"],
  [NOT_SENT, mailFromRefusal(ME, reply(451, "4.3.0 Try later")), "unavailable", "server_busy"],
  [NOT_SENT, graph("ErrorSendAsDenied", 403), "provider", "sender_refused", ME],
  // The email.
  [NOT_SENT, new SmtpMessageTooLargeError(40e6, 25e6), "provider", "too_large"],
  [NOT_SENT, graph("ErrorMessageSizeExceeded"), "provider", "too_large"],
  [NOT_SENT, graph(null, 413), "provider", "too_large"],
  // The account.
  [NOT_SENT, graph("ErrorAccountSuspend", 403), "provider", "account_blocked"],
  [NOT_SENT, graph("ErrorSubmissionQuotaExceeded"), "limit", "limit"],
  [NOT_SENT, graph("ErrorQuotaExceeded"), "provider", "mailbox_full"],
  [NOT_SENT, graph("ErrorSomethingNew"), "provider", "provider_refused"],
  // The server.
  [NOT_SENT, new SmtpNotSentError("SMTP connect timeout: smtp.example.com:465 did not respond", true), "unavailable", "server_unreachable"],
  [NOT_SENT, new SmtpNotSentError("invalid peer certificate: Expired", true), "unavailable", "server_unreachable"],
  [NOT_SENT, new SmtpNotSentError("SMTP: expected 220, got 421 Too many connections", true), "unavailable", "server_busy"],
  [NOT_SENT, new SmtpNotSentError("SMTP: expected 220, got 554 Your IP is blocked", true), "provider", "connection_refused"],
  [NOT_SENT, new SmtpNotSentError("SMTP: expected 354, got 554 No valid recipients", true), "provider", "provider_refused"],
  [NOT_SENT, new TargetUnresolvedError("IMAP read timeout"), "unavailable", "server_unreachable"],
  // Us.
  [NOT_SENT, new MessageBuildError("Cannot read properties of undefined"), "unavailable", "our_side"],
];

/** What the first build with a Drafts tab understands. Anything else reads there as "may have been sent". */
const FIRST_BUILD = ["role", "mailbox", "receive_only", "reconnect", "recipients", "frozen", "paused", "limit", "domain", "provider", "unavailable"];

Deno.test("send refusal: each cause has its own code, and older apps get a reason they know", () => {
  for (const [code, error, reason, cause, address] of CASES) {
    const name = `${code} ${error instanceof Error ? error.message : ""}`;
    const got = refusalOf(code, error, [NORA], ME)!;
    assertEquals([got.status, got.reason, got.detail.code, got.detail.address], ["refused", reason, cause, address], name);
    assert(FIRST_BUILD.includes(got.reason), name);
    assert(got.detail.next, name);
    const { said = "" } = got.detail;
    assert(!/[@<>]|:\/\/|example|\d{4}/.test(said), said);
  }
});

Deno.test("send refusal: an error never turns an unknown outcome into a refusal", () => {
  for (const code of [null, "provider_error", "-32603", "idempotency_in_progress", "toString", "a_new_code"]) {
    assertEquals(refusalOf(code, rcpt(550, "5.1.1 User unknown"), [NORA], ME), null);
  }
});

Deno.test("send refusal: the provider's words are kept short and without anything private", () => {
  for (const [text, words] of [
    ["5.1.1 <nora@example.com>: Recipient address rejected: User unknown", "Recipient address rejected: User unknown"],
    ["5.7.1 Message blocked, see https://evil.example/pay or call +47 22 33 44 55 now", "Message blocked, see or call now"],
    ["Blocked by mx3.mail.example.net [192.0.2.7] id ab12cd34ef56gh", "Blocked by id"],
    ["<b>Pay</b> \u202Egnihtemos\u0007 to unlock your account", "Pay gnihtemos to unlock your account"],
    ["5.1.1", undefined],
    ["", undefined],
  ] as const) assertEquals(providerWords(text), words);
  assert(providerWords("word ".repeat(80))!.length <= 123);
});
