// ---------------------------------------------------------------------------
// Marking the original after a reply or forward on an IMAP mailbox.
//
// Mail clients set \Answered on a message once a reply to it has gone out, and
// $Forwarded after a forward. Teams sharing a mailbox read those as "somebody
// has dealt with this". Until 2026-12-22 this server set neither, so mail it
// answered looked unanswered in every other client (MCPE-8HKHQA). Gmail's API
// and Graph keep their own reply state; this is for IMAP inboxes.
//
// THE RULE: the message has already gone out when any of this runs. Nothing
// here may throw, change the send result or hold it up for long: a send
// reported as failed is a send repeated.
//
// WHICH MESSAGE. An IMAP UID can be stale by the time a draft is sent (the
// original was filed, or the mailbox was rebuilt), so a UID that came out of a
// stored draft is used only if the message there still carries the Message-ID
// being answered. Otherwise INBOX is searched for that Message-ID, and no
// other folder is: a sweep of every folder is too much work for a flag.
//
// X-Draft-Info is Roundcube's own draft header (rcmail_sendmail.php
// #draftinfo_encode). With it, Roundcube sets the flag when a person opens a
// draft made here and sends it from Roundcube. It holds a folder name of the
// mailbox, so it must never be transmitted: draftSendBytes strips it.
// ---------------------------------------------------------------------------

import { decodeModifiedUtf7, encodeModifiedUtf7 } from "./utf7.ts";

export const ANSWERED_FLAG = "\\Answered";
export const FORWARDED_FLAG = "$Forwarded";
export const DRAFT_INFO_HEADER = "X-Draft-Info";

/** How long marking may hold a finished send, at most. */
export const MARK_ORIGINAL_DEADLINE_MS = 6_000;

/** A message by mailbox and UID; `folder` is the decoded server name. */
export interface ImapLocation {
  folder: string;
  uid: number;
}

export interface OriginalToMark {
  how: "replied" | "forwarded";
  /** Where the original is, or was when the draft was made. */
  at?: ImapLocation;
  /** True when `at` was read moments ago for this very send, so it needs no check. */
  fresh?: boolean;
  /** The Message-ID being answered, in any form In-Reply-To may carry. */
  rfcMessageId?: string | null;
}

/** The parts of ImapClient this needs. */
export interface MarkClient {
  selectMailbox(mailbox: string): Promise<void>;
  uidSearch(criteria: string): Promise<number[]>;
  uidStore(uids: number[], flags: string[], mode: "add" | "remove"): Promise<void>;
  fetchHeaderFields(uids: number[], fields: readonly string[]): Promise<{ uid: number; headers: string }[]>;
}

export function hasAnsweredFlag(flags: readonly string[]): boolean {
  return flags.some((flag) => flag.toLowerCase() === "\\answered");
}

/** The first msg-id in a header value, bracketed, or null when it is unusable in a quoted search. */
export function bracketedMessageId(value: string | null | undefined): string | null {
  const text = (value ?? "").trim();
  const id = /<([^<>\s]+)>/.exec(text)?.[1] ?? (/^[^<>\s]+$/.test(text) ? text : null);
  if (!id || id.length > 900 || !/^[\x21-\x7e]+$/.test(id) || /["\\]/.test(id)) return null;
  return `<${id}>`;
}

function headerMessageId(headers: string): string | null {
  const unfolded = headers.replace(/\r?\n[ \t]+/g, " ");
  return bracketedMessageId(/^message-id[ \t]*:(.*)$/im.exec(unfolded)?.[1]);
}

/** Set the flag on the original. Resolves to where it was found, or null; may throw. */
export async function markOriginal(client: MarkClient, original: OriginalToMark): Promise<"location" | "inbox" | null> {
  const flags = [original.how === "replied" ? ANSWERED_FLAG : FORWARDED_FLAG];
  const wanted = bracketedMessageId(original.rfcMessageId);

  if (original.at && (original.fresh || wanted)) {
    const { folder, uid } = original.at;
    let same = original.fresh === true;
    try {
      await client.selectMailbox(folder);
      if (!same) {
        const rows = await client.fetchHeaderFields([uid], ["Message-ID"]);
        same = rows.some((row) => row.uid === uid && headerMessageId(row.headers) === wanted);
      }
    } catch (err) {
      // The folder is gone or renamed: the Message-ID may still find it.
      if (original.fresh || !wanted) throw err;
      same = false;
    }
    if (same) {
      await client.uidStore([uid], flags, "add");
      return "location";
    }
  }

  if (!wanted) return null;
  await client.selectMailbox("INBOX");
  const uids = await client.uidSearch(`HEADER Message-ID "${wanted}"`);
  // HEADER is a substring match and a broken server may answer with
  // everything, so only an answer that can be this one message is used.
  if (uids.length === 0 || uids.length > 5) return null;
  const rows = await client.fetchHeaderFields(uids, ["Message-ID"]);
  const matches = rows.filter((row) => headerMessageId(row.headers) === wanted).map((row) => row.uid);
  if (matches.length === 0) return null;
  await client.uidStore(matches, flags, "add");
  return "inbox";
}

/** The X-Draft-Info value for a reply draft, or null when it cannot be written. */
export function encodeReplyDraftInfo(at: ImapLocation): string | null {
  if (!Number.isInteger(at.uid) || at.uid <= 0 || at.folder.length === 0) return null;
  // Roundcube holds folder names in their wire form, modified UTF-7.
  const wire = encodeModifiedUtf7(at.folder);
  if (!/^[\x20-\x7e]+$/.test(wire) || wire.length > 600) return null;
  return `type=reply; uid=${at.uid}; folder=B::${btoa(wire)}`;
}

/** Reads an X-Draft-Info value, ours or Roundcube's own. Only a reply to one message is understood. */
export function parseReplyDraftInfo(value: string | null | undefined): ImapLocation | null {
  if (!value) return null;
  const fields = new Map<string, string>();
  for (const part of value.split(/;\s*/)) {
    const eq = part.indexOf("=");
    if (eq > 0) fields.set(part.slice(0, eq).trim(), part.slice(eq + 1).trim());
  }
  const uid = fields.get("uid") ?? "";
  if (fields.get("type") !== "reply" || !/^[1-9]\d{0,9}$/.test(uid)) return null;
  let folder = fields.get("folder") ?? "";
  if (folder.startsWith("B::")) {
    try {
      folder = atob(folder.slice(3).replace(/\s+/g, ""));
    } catch {
      return null;
    }
  }
  // deno-lint-ignore no-control-regex
  if (folder.length === 0 || /[\x00-\x1f\x7f]/.test(folder)) return null;
  return { folder: decodeModifiedUtf7(folder), uid: Number(uid) };
}
