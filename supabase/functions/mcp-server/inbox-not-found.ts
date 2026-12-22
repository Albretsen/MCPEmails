/**
 * A selector (`inbox_id` / `inbox`) that named no inbox this key can use:
 * what to tell the assistant, and what to record about it.
 *
 * Measured 2026-12-22 on one day of production calls: about 90% of these were
 * a well-formed email address that is simply not connected, most often one of
 * the user's own addresses that the assistant already knew (a fifth were the
 * MCPEmails login itself). They were typically the first call of a chat. The
 * answer used to say only "call inbox_list", so assistants guessed again or
 * stopped. It now names the inboxes the key can use, as the ambiguous answer
 * always has.
 *
 * It never picks one. The caller named a mailbox, and reading or sending from
 * a different one is worse than an error, even when only one is connected.
 *
 * Audit contract (same as folder-resolve-diagnostics.ts): the value the caller
 * typed is never persisted, in whole or in part. Every field is an enum this
 * file owns or a count. Nothing here may be derived from an inbox the key
 * cannot access, such as a teammate's private mailbox: that would record, and
 * show, that it exists. Pure: rows in, payload out.
 */

import { type ChoiceInbox, type InboxChoice, inboxHealthStatus } from "./inbox-health.ts";

/** Persisted. Add freely, never rename. */
export type InboxSelectorClass =
  /** Every selector given names a usable inbox now: the first lookup failed. */
  | "accessible_on_recheck"
  /** `inbox: "all"`. Only `inbox_id` takes that value. */
  | "all_keyword"
  /** A UUID: a removed inbox, another account's, or outside the key's list. */
  | "uuid"
  /** The address the user signs in to MCPEmails with. */
  | "account_login"
  /** A documentation-style address (user@example.com). */
  | "placeholder"
  /** The same Gmail account as a usable inbox, written with other dots or a +tag. */
  | "address_variant"
  /** Another address on a usable inbox's own (non-freemail) domain. */
  | "same_domain"
  | "other_address"
  /** No "@" at all: a display name, a provider, a folder. */
  | "not_an_address";

export interface InboxSelectorAuditDetails {
  phase: "resolve_inbox";
  arg: "inbox_id" | "inbox";
  input_class: InboxSelectorClass;
  /** Inboxes this key can use right now. */
  usable: number;
  /** Inboxes this key can see that need reconnecting. */
  needs_reconnect: number;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PLACEHOLDER_RE = /@(?:example\.(?:com|org|net)|yourdomain\.com|domain\.com)$/;
const FREEMAIL = new Set([
  "gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "live.com", "msn.com",
  "yahoo.com", "ymail.com", "aol.com", "icloud.com", "me.com", "mac.com", "gmx.com",
  "gmx.de", "gmx.net", "web.de", "t-online.de", "proton.me", "protonmail.com", "zoho.com",
  "mail.com", "fastmail.com", "naver.com", "daum.net", "free.fr", "orange.fr", "libero.it",
]);

const clean = (value: unknown): string => typeof value === "string" ? value.trim().toLowerCase() : "";
const domainOf = (address: string): string => address.slice(address.lastIndexOf("@") + 1);

/** One spelling per Gmail account; any other address unchanged. */
function canonicalAddress(address: string): string {
  const domain = domainOf(address);
  if (domain !== "gmail.com" && domain !== "googlemail.com") return address;
  const local = address.slice(0, address.lastIndexOf("@")).replace(/\+.*$/, "").replaceAll(".", "");
  return `${local}@gmail.com`;
}

function names(value: string, inbox: ChoiceInbox): boolean {
  return value === inbox.id.toLowerCase() || value === inbox.email_address.toLowerCase();
}

function classify(value: string, usable: readonly ChoiceInbox[], loginEmail: string): InboxSelectorClass {
  if (value === "all") return "all_keyword";
  if (UUID_RE.test(value)) return "uuid";
  if (!value.includes("@")) return "not_an_address";
  if (PLACEHOLDER_RE.test(value)) return "placeholder";
  if (usable.some((ib) => canonicalAddress(clean(ib.email_address)) === canonicalAddress(value))) return "address_variant";
  if (value === loginEmail) return "account_login";
  const domain = domainOf(value);
  if (!FREEMAIL.has(domain) && usable.some((ib) => domainOf(clean(ib.email_address)) === domain)) return "same_domain";
  return "other_address";
}

/**
 * `accessible` is only what this key can see, active and 'error' rows alike.
 * `loginEmail` is the address of the person the key acts as.
 */
export function inboxSelectorAuditDetails(
  args: Record<string, unknown>,
  accessible: readonly ChoiceInbox[],
  loginEmail: unknown,
): InboxSelectorAuditDetails {
  const usable = accessible.filter((ib) => ib.status === "active");
  const given = (["inbox_id", "inbox"] as const)
    .map((arg) => ({ arg, value: clean(args[arg]) }))
    .filter(({ value }) => value !== "");
  // With both given, the one that names nothing is the one to describe.
  const failed = given.find(({ value }) => !usable.some((ib) => names(value, ib)));
  return {
    phase: "resolve_inbox",
    arg: failed?.arg ?? given[0]?.arg ?? "inbox",
    input_class: failed ? classify(failed.value, usable, clean(loginEmail)) : "accessible_on_recheck",
    usable: usable.length,
    needs_reconnect: accessible.length - usable.length,
  };
}

/**
 * The refusal, naming every inbox the key can use and choosing none of them.
 *
 * An inbox that needs reconnecting is only mentioned, without its address or
 * link: the caller named something else, and a reconnect link here would read
 * as the fix for that (pinned by outlook-reconnect.test.ts).
 */
export function inboxNotFoundChoice(
  accessible: readonly ChoiceInbox[],
  details: InboxSelectorAuditDetails,
  connectUrl: string,
  /** This call could take `inbox_id: "all"`. */
  allInboxesOffered = false,
): InboxChoice {
  if (details.input_class === "accessible_on_recheck") {
    return {
      text: "The inbox could not be looked up just now, so nothing was done. Retry the same call.",
      structuredContent: { error: "inbox_not_found" },
    };
  }
  const usable = accessible.filter((ib) => inboxHealthStatus(ib) === null);
  let text = "No inbox matches the given inbox_id/inbox. Nothing was done.";
  if (usable.length > 0) {
    const one = usable.length === 1;
    text += (one ? " The only inbox available here is:\n" : " The inboxes available here are:\n") +
      usable.map((ib) => `  • ${ib.email_address} — inbox_id: ${ib.id}`).join("\n") +
      `\nIf the user did not name a mailbox, or meant ${one ? "this one" : "one of these"}, ` +
      "retry this same tool with its inbox_id" +
      (allInboxesOffered ? ' (or inbox_id "all" to search every inbox)' : "") + ". " +
      "If they asked for a different mailbox, do not use another in its place: tell them it is not " +
      `available here and that they can connect it at ${connectUrl} .`;
  }
  if (usable.length < accessible.length) {
    text += (usable.length > 0 ? "\n" : " ") +
      `${usable.length > 0 ? "Other inboxes here" : "The inboxes connected here"} need attention before they can be used. ` +
      "Call inbox_list to see which, and tell the user.";
  }
  return {
    text,
    structuredContent: {
      error: "inbox_not_found",
      inboxes: usable.map((ib) => ({
        inbox_id: ib.id,
        email_address: ib.email_address,
        display_name: ib.display_name ?? null,
        provider: ib.provider,
      })),
    },
  };
}
