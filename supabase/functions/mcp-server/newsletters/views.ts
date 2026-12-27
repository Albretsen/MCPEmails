/**
 * What the core hands to whoever shows it: the MCP tools, the chat card, the
 * dashboard and the approval page. Types only.
 */
import type { PlatformId, PublicStatus, Totals } from "./contract.ts";

// ── What is wrong, in codes. Each surface has its own words for them. ───────

/** Something about the newsletter a person must see. `blocks`: it cannot be approved like this. */
export type ProblemCode =
  | "missing_address"
  | "missing_unsubscribe"
  | "unverified_sender"
  | "missing_pictures"
  /** `[price]`, `{{first_name}}`, `example.com`: a gap the AI app left. */
  | "placeholder"
  | "no_people"
  /** The list or the tag no longer exists on the platform. */
  | "list_gone"
  /** Somebody chose recipients in the platform that are not one list or one part of it. */
  | "list_unclear"
  /** It was going out and was stopped. Some people may already have it. */
  | "stopped"
  /** The app says nobody told it this. `detail`: one statement on each line. */
  | "unconfirmed"
  | "reconnect"
  | "platform_plan"
  /** The account or the workspace is set to drafts only. */
  | "drafts_only"
  /** A link goes nowhere, or not to https. */
  | "bad_link"
  /** A link did not answer. A warning: some sites refuse robots. */
  | "dead_link"
  /** "Friday 9 January" when the 9th is a Saturday. */
  | "weekday_mismatch"
  /** A date in the text is before the newsletter goes out. */
  | "date_passed"
  /** The same subject went to this list recently. */
  | "repeat"
  | "too_large";

export interface Problem {
  code: ProblemCode;
  blocks: boolean;
  /** The words, link or name it is about. Plain text from the newsletter: never trusted as markup. */
  detail: string | null;
}

/** Why an action did not happen. Nothing was changed, except with `half_saved` and `unknown_outcome`: there we do not know. */
export type RefusalCode =
  // access
  | "not_enabled" | "plan_required" | "not_connected" | "no_access" | "not_allowed" | "reconnect"
  /** "Reconnect" with the key of another account. */
  | "other_account"
  // what was asked for
  | "unknown_list" | "ambiguous_list" | "unknown_part" | "unknown_sender" | "no_sender"
  | "empty" | "too_long" | "too_large" | "placeholder" | "bad_link" | "bad_picture"
  // state
  | "not_found" | "gone" | "made_on_platform" | "edited_on_platform" | "is_scheduled" | "is_sending" | "is_sent" | "nothing_to_cancel"
  /** Stopped on its way: some people may already have it. */
  | "stopped"
  /** Somebody else changes, approves or schedules it at this very moment. */
  | "being_changed"
  /** The draft exists, but not everything of it was saved, or nobody could confirm it. `audience`: the wrong people are chosen. */
  | "half_saved"
  // time
  | "bad_time" | "not_quarter" | "too_soon" | "too_far"
  // cannot be scheduled as it is
  | "drafts_only" | "platform_plan" | "missing_address" | "missing_unsubscribe" | "missing_pictures"
  | "unverified_sender" | "no_people"
  // the decision
  | "changed" | "list_changed" | "tick_needed" | "expired" | "already_decided"
  // the platform
  | "platform_refused" | "platform_busy" | "platform_unavailable" | "unknown_outcome" | "test_not_available"
  | "pictures_not_available";

export interface Refusal {
  ok: false;
  code: RefusalCode;
  /** The value it is about: the unknown id, the placeholder, the platform's own message. */
  detail?: string | null;
  /** Times that would work, ISO, for `not_quarter`, `too_soon` and `bad_time`. */
  suggestions?: string[];
  /** For `list_changed`. */
  people?: { shown: number | null; now: number | null };
}

// ── Reading the text ────────────────────────────────────────────────────────

export interface ReviewedLink {
  /** The words people see, or the alt text of a linked picture. */
  label: string;
  url: string;
  /** `harbourlane.example`; for mailto and tel the address itself. */
  host: string;
  button: boolean;
}

export interface Fact {
  /** Snippet around a number, e.g. "revision 2", never a count of warnings. */
  context?: string;
  /** As written in the newsletter: "Saturday 13 February", "kr 249", "20 %". */
  text: string;
  kind: "date" | "time" | "price" | "percent" | "number";
}

export interface Checks {
  unsubscribeLink: boolean;
  postalAddress: boolean;
  /** Null: the platform does not say. It decides when it is asked to schedule. */
  verifiedSender: boolean | null;
}

// ── One newsletter ──────────────────────────────────────────────────────────

export interface NewsletterView {
  id: string;
  /** The open or last request for approval. Its page is `/approvals/<requestId>`. */
  requestId: string | null;
  status: PublicStatus;
  platform: { key: PlatformId; name: string };
  accountName: string;
  subject: string;
  previewText: string;
  list: {
    audienceUnknown?: boolean;
    name: string;
    /** The tag or segment, when it is not the whole list. */
    partName: string | null;
    /** As counted at `countedAt`. */
    people: number | null;
    /** As it was when approval was asked for. */
    asked: number | null;
    countedAt: string | null;
  };
  from: { name: string; email: string; replyTo: string };
  /** IANA. Every time on every surface is shown in this zone, with its name. */
  timeZone: string;
  sendAt: string | null;
  /** The request closes then. */
  decideBy: string | null;
  cancelUntil: string | null;
  sentAt: string | null;
  /** What the platform holds right now. Null when it could not be read. */
  content: { html: string; text: string; hash: string } | null;
  /** The Markdown the AI app wrote. Null when the platform holds something else, or it was made there. */
  body: string | null;
  /** Somebody changed it in the platform after we saved it. */
  editedThere: boolean;
  /** What is different from what was asked for. Empty: nothing. */
  changed: ("text" | "subject" | "sender" | "list" | "people")[];
  links: ReviewedLink[];
  facts: Fact[];
  /** What each missing picture should show, in the order they appear. */
  picturesToAdd: string[];
  checks: Checks;
  problems: Problem[];
  /** "Everyone on this list agreed to get our newsletter." has not been ticked for this list yet. */
  tickNeeded: boolean;
  test: { to: string; at: string; /** Of exactly this version. */ current: boolean } | null;
  asked: { app: string | null; person: string | null; at: string } | null;
  decided: { by: string | null; at: string; note: string | null } | null;
  totals: Totals | null;
  editUrl: string | null;
  editBlockedBy?: "plan" | "external" | "unknown" | "platform_edit" | "busy" | "status";
  can: { edit?: boolean; test: boolean; schedule: boolean; cancel: boolean; addPictures: boolean };
}

/** Taking people off a list, because they wrote in and asked. */
export interface RemovalView {
  requestId: string;
  /** `unknown`: people are being taken off at this moment. */
  status: PublicStatus | "done";
  platform: { key: PlatformId; name: string };
  accountName: string;
  listName: string;
  /** Who is still to be taken off. Emptied once it is decided. */
  people: { name: string; email: string; quote: string }[];
  /** How many that are. Once it is decided: how many were asked for. */
  count: number;
  /** Taken off so far, over every attempt. True even when the request was rejected or closed after that. */
  removed: number;
  /** Looked for, and not on the list. */
  notFound: number;
  decideBy: string;
  asked: { app: string | null; person: string | null; at: string } | null;
  decided: { by: string | null; at: string; note: string | null } | null;
}

/** A row in the overview: no content, cheap to read. */
export interface NewsletterRow {
  testAt?: string | null;
  audienceUnknown?: boolean;
  id: string;
  connectionId: string;
  /** The account's. */
  timeZone: string;
  requestId: string | null;
  /** False: made in the platform. Can be read, not changed. */
  madeHere: boolean;
  status: PublicStatus;
  /** It was going out and was stopped, so some people may already have it. Its status is "unknown". */
  stopped: boolean;
  platform: { key: PlatformId; name: string };
  subject: string;
  listName: string;
  partName: string | null;
  people: number | null;
  sendAt: string | null;
  sentAt: string | null;
  decideBy: string | null;
  cancelUntil: string | null;
  note: string | null;
  totals: Totals | null;
  editUrl: string | null;
  updatedAt: string;
}
