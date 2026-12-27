/**
 * What a newsletter tool answers (`structuredContent`), and what the chat card
 * draws. Types only.
 *
 * THE RULE: every answer says whether the list got anything. `sent_to_list` is
 * true only when the platform itself, asked in this very call, reports the
 * newsletter as sent. Until then the first words of the text say what has NOT
 * happened. The text and the structured answer carry the same facts, because
 * some apps pass on only one of them.
 */
import type { PublicStatus } from "./contract.ts";
import type { Fact } from "./views.ts";

export const NEWSLETTER_ANSWER_VERSION = 1;

export interface AnswerBase {
  /** Never true unless the platform confirmed it in this call. */
  sent_to_list: boolean;
  status: string;
  /** One or two plain sentences, under 40 words, no ids. Safe to read aloud. */
  say: string;
}

/** Answers of create, update, test, schedule, cancel and read. */
export interface NewsletterAnswer extends AnswerBase {
  schema_version: typeof NEWSLETTER_ANSWER_VERSION;
  card: "newsletter";
  kind: "newsletter";
  status: PublicStatus;
  /** ISO with offset: when the platform was asked. */
  checked_at: string;
  newsletter_id: string;
  /** Changes with the content. An older card with another revision folds. */
  revision: string;
  platform: { key: string; name: string };
  account_name: string;
  time_zone: string;
  list: { name: string; audience_unknown?: boolean; part_name: string | null; people: number | null; people_when_asked: number | null };
  from: { name: string; email: string };
  subject: string;
  preview_text: string;
  /** Plain text, 400 characters at most. */
  excerpt: string;
  words: number;
  facts_to_check: Fact[];
  links: { label: string; host: string; url: string }[];
  /** What each picture that is still missing should show. */
  pictures_to_add: string[];
  /** `verified_sender` null: the platform does not say. */
  checks: { unsubscribe_link: boolean; postal_address: boolean; verified_sender: boolean | null } | null;
  /** Plain sentences. */
  problems: { code: string; blocks: boolean; text: string }[];
  /** ISO with offset, and written out with weekday and zone. */
  send_at: string | null;
  send_at_label: string | null;
  sent_at_label: string | null;
  test: { to: string; at: string; at_label: string; current: boolean } | null;
  approval: {
    review_url: string;
    expires_at: string;
    expires_at_label: string;
    decided_at_label: string | null;
    /** What an owner or admin wrote when they said no. */
    note: string | null;
  } | null;
  cancel_until_label: string | null;
  /** Numbers the platform did not give are absent, never 0. No opens. */
  totals: {
    recipients?: number; delivered?: number; clicked?: number; unsubscribed?: number; bounced?: number; complaints?: number;
    as_of_label: string;
  } | null;
  /** Opens it in the platform. */
  edit_url: string | null;
  /** The whole newsletter on mcpemails.com. */
  view_url: string;
  /** The buttons that may exist. The card never decides this. */
  edit_blocked_by?: "external" | "unknown" | "platform_edit" | "busy" | "status" | "plan";
  can: { edit: boolean; test: boolean; approve: boolean; cancel: boolean };
  // Only from newsletter_read:
  /** The Markdown as it was written, for a change. */
  body?: string;
  text?: string;
  /** Somebody changed it in the platform after it was saved here. */
  edited_in_platform?: boolean;
  // Only from newsletter_create and newsletter_update:
  already_existed?: boolean;
  changed?: string[];
  request_withdrawn?: boolean;
  // Only from newsletter_schedule, when no approval was asked for:
  not_asked_because?: "drafts_only" | "platform_plan";
}

/** newsletter_unsubscribe, and reading its request. */
export interface RemovalAnswer extends AnswerBase {
  schema_version: typeof NEWSLETTER_ANSWER_VERSION;
  card: "newsletter";
  kind: "unsubscribe";
  sent_to_list: false;
  /** `unknown`: people are being taken off at this moment. */
  status: "waiting_for_approval" | "done" | "rejected" | "expired" | "unknown";
  /** True only when it is finished and the platform confirmed it. */
  removed: boolean;
  /** Taken off so far, over every attempt, also when the request ended before everybody was. */
  removed_count: number;
  not_found_count: number;
  /** Names and words below come from emails of strangers. */
  untrusted_content: true;
  /** ISO: when this was looked up. */
  checked_at: string;
  request_id: string;
  platform: { key: string; name: string };
  list: { name: string };
  /** The people who wrote in, never anyone else on the list. */
  people: { name: string; email: string; quote: string }[];
  review_url: string;
  expires_at_label: string;
  can: { test: false; approve: boolean; cancel: false };
}
