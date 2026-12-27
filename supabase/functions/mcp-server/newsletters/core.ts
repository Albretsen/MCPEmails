/**
 * Everything that happens to a newsletter, in one place, for both doors: the
 * MCP tools and the web app call the same functions.
 *
 * Membership, plan and rollout are checked by the caller. What an AI app may
 * use is passed in as `access`: the ids of the accounts it may use. The role is
 * checked here once more for everything only an owner or admin may do.
 *
 * This file holds the types and names the parts:
 *   accounts.ts   connecting, settings, which app may use what
 *   state.ts      what the platform says now, and what we show of it
 *   saving.ts     writing to a draft, one at a time
 *   drafts.ts     create, change, test, ask, cancel
 *   approval.ts   the only code that schedules
 *   removals.ts   taking people off a list who asked for it
 *   dispatch.ts   notices and follow-up, once a minute
 */
import type { ListInfo, PlatformId, Sender } from "./contract.ts";
import type { NewsletterView, Refusal, RemovalView } from "./views.ts";

/** Everything outside this folder that newsletters need. */
export interface Deps {
  /** A service-role Supabase client. */
  // deno-lint-ignore no-explicit-any
  db: { from(table: string): any; rpc(name: string, args?: Record<string, unknown>): any };
  encrypt(text: string): Promise<string>;
  decrypt(text: string): Promise<string>;
  fetch: typeof fetch;
  now(): Date;
  /** `https://mcpemails.com`, `https://staging.mcpemails.com`, … without a slash at the end. */
  appUrl: string;
  env(name: string): string | undefined;
  /** Between two looks at a platform that needs a moment. Only tests bring their own. */
  wait?(ms: number): Promise<void>;
  /** Whether a public website is behind this name. Without it, links are not tried. */
  hostAllowed?(host: string): Promise<boolean>;
}

/** Who does it: a person in the browser (`app` null), or an AI app. */
export interface Actor {
  workspaceId: string;
  userId: string | null;
  app: { keyId: string; name: string | null } | null;
}

/** A signed-in member. Only `owner` and `admin` may connect, change settings, approve, reject and cancel. */
export interface Person {
  workspaceId: string;
  userId: string;
  role: string;
}

export type Answer<T> = ({ ok: true } & T) | Refusal;

export interface Look {
  businessName: string;
  postalAddress: string;
  /** "You get this email because you signed up in our shop." Empty: a neutral line with the business name. */
  reason: string;
  logoUrl: string | null;
  /** `#b4532a`, lower case. */
  color: string | null;
}

/** What an AI app may know about an account. */
export interface AccountView {
  id: string;
  platform: { key: PlatformId; name: string };
  accountName: string;
  /** `expired`: the platform no longer accepts the sign-in or key. */
  status: "active" | "expired";
  /** What the customer picked. */
  canSchedule: boolean;
  /** Why it is drafts only all the same. */
  schedulingBlockedBy: "platform_plan" | "switched_off" | null;
  timeZone: string;
  lists: ListInfo[];
  senders: Sender[];
  /** ISO: when lists and senders were read from the platform. */
  overviewAt: string | null;
}

export interface ConnectionView extends AccountView {
  planName: string | null;
  look: Look;
  newApps: boolean;
  /** Keys with their own yes or no. All others follow `newApps`. */
  access: Record<string, boolean>;
  /** Newsletters the platform still sends after a disconnect. */
  scheduledCount: number;
  connectedAt: string;
}

export interface SettingsChange {
  canSchedule?: boolean;
  newApps?: boolean;
  timeZone?: string;
  look?: Partial<Look>;
}

export interface NewDraft {
  /** Needed only when the same list id exists in several accounts. */
  accountId?: string;
  listId: string;
  partId?: string | null;
  subject: string;
  previewText?: string;
  /** Markdown. Ignored when `html` is given. */
  body?: string;
  html?: string;
  /** One of the account's own sender addresses. */
  from?: string;
  /** Sets the words in the footer and the reading direction. */
  language?: string;
  /** Statements in the text that nobody told the app. Marked for the person who approves. */
  unconfirmed?: string[];
}

/** Left-out fields keep their value. `partId: null` means everyone on the list. */
export type DraftChange = Partial<Omit<NewDraft, "accountId">> & { replacePlatformEdits?: boolean };

export type OpenRequest =
  | { kind: "send"; view: NewsletterView }
  | { kind: "unsubscribe"; view: RemovalView };

/** What was on the page when the button was pressed. Anything else at the platform by then: `changed` or `list_changed`, and nothing is scheduled. */
export interface Shown {
  hash: string;
  people: number | null;
  /** ISO with offset. The approver may pick another time than was asked for. */
  sendAt: string;
  /** The tick box. Needed once per list. */
  listConfirmed: boolean;
}

export interface Notice {
  /**
   * `not_sent`: a person approved it, and it is a draft again or gone.
   * `stopped`: it was stopped after its send time, so some people may have it.
   */
  kind: "asked" | "reminder" | "expired" | "scheduled" | "not_sent" | "stopped";
  /** For `expired`. False: the platform did not say that it is still a draft, so nobody may claim that nothing was sent. */
  checked: boolean;
  requestId: string;
  workspaceId: string;
  request: "send" | "unsubscribe";
  subject: string | null;
  listName: string;
  people: number | null;
  platformName: string;
  sendAt: string | null;
  decideBy: string;
  timeZone: string;
  appName: string | null;
  /** User ids: who asked, and who approved. */
  askedBy: string | null;
  decidedBy: string | null;
}

export {
  accountsForApp, appHasAccount, connectAccount, disconnectAccount, listConnections, refreshAccount, saveSettings, setAppAccess,
} from "./accounts.ts";
export { askToSchedule, cancelNewsletter, createNewsletter, testNewsletter, updateNewsletter } from "./drafts.ts";
export { listNewsletters, readNewsletter } from "./reading.ts";
export { approveNewsletter, openRequest, rejectRequest } from "./approval.ts";
export { approveRemoval, askForRemoval, waitingRemovals } from "./removals.ts";
export { runDispatch } from "./dispatch.ts";
