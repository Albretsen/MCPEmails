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

/** What a draft that is being forwarded says when it names no usable location. */
export const FORWARD_DRAFT_INFO = "type=forward; uid=0";

/**
 * Reads an X-Draft-Info value, ours or Roundcube's own. `at` is missing when
 * the value names no single message (Roundcube lists several for a forward of
 * several). Null for anything that is not a reply or a forward.
 */
export function parseDraftInfo(
  value: string | null | undefined,
): { how: OriginalToMark["how"]; at?: ImapLocation } | null {
  if (!value) return null;
  const fields = new Map<string, string>();
  for (const part of value.split(/;\s*/)) {
    const eq = part.indexOf("=");
    if (eq > 0) fields.set(part.slice(0, eq).trim(), part.slice(eq + 1).trim());
  }
  const type = fields.get("type");
  if (type !== "reply" && type !== "forward") return null;
  const how = type === "reply" ? "replied" : "forwarded";
  const uid = fields.get("uid") ?? "";
  if (!/^[1-9]\d{0,9}$/.test(uid)) return { how };
  let folder = fields.get("folder") ?? "";
  if (folder.startsWith("B::")) {
    try {
      folder = atob(folder.slice(3).replace(/\s+/g, ""));
    } catch {
      return { how };
    }
  }
  // deno-lint-ignore no-control-regex
  if (folder.length === 0 || /[\x00-\x1f\x7f]/.test(folder)) return { how };
  return { how, at: { folder: decodeModifiedUtf7(folder), uid: Number(uid) } };
}

/**
 * The message a stored draft answers or forwards, from the draft's own headers.
 *
 * In-Reply-To alone does not mean a reply: Roundcube and Thunderbird write it
 * on a forward too. Roundcube says which in X-Draft-Info, Thunderbird by
 * adding X-Forwarded-Message-Id.
 */
export function originalOfDraft(header: (name: string) => string | null | undefined): OriginalToMark | null {
  const info = parseDraftInfo(header(DRAFT_INFO_HEADER));
  const forwarded = header("X-Forwarded-Message-Id");
  const how = info?.how ?? (forwarded ? "forwarded" : "replied");
  const rfcMessageId = (how === "forwarded" && forwarded) || header("In-Reply-To");
  return rfcMessageId ? { how, at: info?.at, rfcMessageId } : null;
}

/**
 * The X-Draft-Info a rebuilt draft keeps, so an edit through us does not lose
 * whether it is a reply or a forward. With `named` false the mailbox location
 * is left out: a host whose own web client may send the draft as it stands.
 */
export function carriedDraftInfo(header: (name: string) => string | null | undefined, named: boolean): string | undefined {
  const stored = header(DRAFT_INFO_HEADER);
  const info = parseDraftInfo(stored);
  if (info && named) return stored!.trim();
  return info?.how === "forwarded" || (!info && header("X-Forwarded-Message-Id")) ? FORWARD_DRAFT_INFO : undefined;
}
