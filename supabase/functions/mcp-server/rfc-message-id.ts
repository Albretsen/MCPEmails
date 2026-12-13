/**
 * One format for RFC 5322 Message-IDs in tool results.
 *
 * WHY. Two kinds of id travel under `message_id` (blind test round 2,
 * 2026-12-13). Reads, lists and searches return the provider id an agent
 * passes back (`INBOX:253`, a Gmail or Graph id). An IMAP send, reply,
 * forward or draft send returns the Message-ID header instead
 * (`<abc@mcpemails.com>`), because that is the only id it has. The brackets
 * also differed: an IMAP read gave `in_reply_to` bare, a send result and a
 * Gmail or Outlook read gave it in angle brackets, so comparing the two as
 * strings failed.
 *
 * WHAT. Every result now spells a Message-ID the same way: bare, no angle
 * brackets, as client-api's thread rows always have. A send result whose
 * `message_id` is a Message-ID gains `rfc_message_id` (the field an agent can
 * compare with a read's `rfc_message_id` and `in_reply_to`), and its
 * `in_reply_to` loses the brackets. `message_id` itself is left as it was:
 * reminder follow_up and the cards read it, and clients may hold it.
 *
 * Pure, so a test can run it; index.ts applies it to the four send dispatches.
 */

import { messageIdsOf } from "./first-party.ts";
import { cleanRfcMessageId, looksLikeRfcMessageId } from "./reminders-engine.ts";

/** The first Message-ID in a header value, without angle brackets, or null. */
export function bareMessageId(value: string | null | undefined): string | null {
  return messageIdsOf(value)[0] ?? null;
}

/** Every Message-ID in a References-style value, without angle brackets. */
export function bareMessageIds(value: string | null | undefined): string[] {
  return messageIdsOf(value);
}

/**
 * A send result with `rfc_message_id` added after `message_id` when that is a
 * Message-ID, and a bracketed `in_reply_to` made bare. Returns the input
 * object itself when nothing changes, so a caller can tell by identity.
 */
export function withRfcMessageIdFields(result: Record<string, unknown>): Record<string, unknown> {
  const messageId = result["message_id"];
  const rfc = typeof messageId === "string" && looksLikeRfcMessageId(messageId)
    ? cleanRfcMessageId(messageId)
    : null;
  const inReplyTo = result["in_reply_to"];
  const bareParent = typeof inReplyTo === "string" && inReplyTo.trim().startsWith("<") &&
      looksLikeRfcMessageId(inReplyTo)
    ? cleanRfcMessageId(inReplyTo)
    : null;
  const addRfc = rfc !== null && !("rfc_message_id" in result);
  if (!addRfc && bareParent === null) return result;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(result)) {
    out[key] = key === "in_reply_to" && bareParent !== null ? bareParent : value;
    if (key === "message_id" && addRfc) out["rfc_message_id"] = rfc;
  }
  return out;
}

/**
 * The ids a `draft` reply result names. `in_reply_to` means a Message-ID in
 * every other result, so the server id of the message answered travels as
 * `replying_to` (blind test 2026-12-13: a reply draft said
 * `in_reply_to: "INBOX:212"`). `in_reply_to` is the original's Message-ID,
 * bare, when the path already read it, and absent otherwise.
 */
export function draftReplyIds(
  serverMessageId: string,
  originalMessageIdHeader: string | null | undefined,
): { replying_to: string; in_reply_to?: string } {
  const rfc = bareMessageId(originalMessageIdHeader);
  return rfc ? { replying_to: serverMessageId, in_reply_to: rfc } : { replying_to: serverMessageId };
}

interface ToolOutcomeLike {
  result: {
    content?: { type: string; text?: string }[];
    structuredContent?: unknown;
    isError?: boolean;
  };
}

/**
 * {@link withRfcMessageIdFields} over a successful jsonOk outcome. The text
 * block is rewritten only when it is exactly the JSON of structuredContent, so
 * the two can never disagree; any other shape is returned untouched.
 */
export function rfcIdOutcome<T extends ToolOutcomeLike | null>(outcome: T): T {
  if (!outcome || outcome.result.isError === true) return outcome;
  const sc = outcome.result.structuredContent;
  if (!sc || typeof sc !== "object" || Array.isArray(sc)) return outcome;
  const next = withRfcMessageIdFields(sc as Record<string, unknown>);
  if (next === sc) return outcome;
  const content = outcome.result.content ?? [];
  const textIndex = content.findIndex((c) => c.type === "text");
  if (textIndex < 0 || content[textIndex].text !== JSON.stringify(sc)) return outcome;
  const nextContent = content.slice();
  nextContent[textIndex] = { ...content[textIndex], text: JSON.stringify(next) };
  return { ...outcome, result: { ...outcome.result, content: nextContent, structuredContent: next } };
}
