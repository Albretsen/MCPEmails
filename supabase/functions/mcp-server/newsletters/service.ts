/**
 * The newsletter tools: who may call them, and what they answer.
 *
 * Every answer says whether the list got anything (answers.ts), in the text as
 * well as in the structured part, because some apps pass on only one of them.
 * Everything in it that came from a platform or an email is treated as text.
 */
import { neutralizeDeep, neutralizeText } from "../text-safety.ts";
import { NEWSLETTER_ANSWER_VERSION } from "./answers.ts";
import type { NewsletterAnswer, RemovalAnswer } from "./answers.ts";
import {
  accountsForApp, type AccountView, type Actor, type Answer, appHasAccount, askForRemoval, askToSchedule, cancelNewsletter,
  createNewsletter, type Deps, type DraftChange, listNewsletters, openRequest, readNewsletter, testNewsletter, updateNewsletter,
} from "./core.ts";
import { type NewsletterPolicy, readNewsletterPolicy } from "./rollout.ts";
import { LIMITS } from "./contract.ts";
import { timeLabel, zonedIso } from "./schedule-time.ts";
import { isOpen } from "./state.ts";
import { listedNewsletterTools, type NewsletterTool } from "./tools.ts";
import type { NewsletterView, Refusal, RefusalCode, RemovalView } from "./views.ts";
import { count, people, type Place, problemText, refusalText } from "./words.ts";

/** The parts of a key that decide what it may do here. */
export interface NewsletterKey {
  id: string;
  workspace_id: string;
  created_by?: string | null;
  name: string;
  scopes: readonly string[];
}

export interface NewsletterHost {
  openAiOAuth: boolean;
  deps: Deps;
  /** Pro or Business. Null: the plan could not be read. */
  planAllows(): Promise<boolean | null>;
  /** The inboxes this key may use, the oldest first. */
  inboxes(): Promise<{ id: string; address: string }[]>;
  /** Those of these emails that this key can read. */
  emails(inboxId: string, messageIds: string[]): Promise<{ name: string | null; address: string; text: string }[]>;
}

export interface Outcome {
  result: { content: { type: "text"; text: string }[]; structuredContent: Record<string, unknown>; isError?: true; _meta?: Record<string, unknown> };
  logStatus: "success" | "error";
  logErrorCode: string | null;
}

/** Whoever made the key still belongs to the workspace. */
async function isMember(db: Deps["db"], key: NewsletterKey): Promise<boolean> {
  if (!key.created_by) return false;
  const { data } = await db.from("workspace_members").select("role").eq("workspace_id", key.workspace_id).eq("user_id", key.created_by).maybeSingle();
  return ["owner", "admin", "member"].includes(data?.role);
}

/** Which tools this key is shown. ChatGPT keeps one list for all accounts, so it is shown the tools before an account is connected. */
export async function newsletterListing(
  db: Deps["db"], policy: NewsletterPolicy, key: NewsletterKey, openAi: boolean,
): Promise<NewsletterTool[]> {
  if (!policy.enabled || (openAi && !policy.chatgpt)) return [];
  try {
    const [member, account] = await Promise.all([
      isMember(db, key), openAi || appHasAccount({ db } as Deps, key.workspace_id, key.id),
    ]);
    return member && account ? listedNewsletterTools(policy, key.scopes) : [];
  } catch {
    // Nobody loses their email tools because this could not be looked up.
    console.error("[newsletters] listing failed");
    return [];
  }
}

/** "OAuth: Claude (2)" is "Claude" to a person. */
export const appName = (key: NewsletterKey) => key.name.replace(/^OAuth: /, "").replace(/ \(\d+\)$/, "").trim().slice(0, 80) || null;

const text = (value: unknown): string | undefined => typeof value === "string" && value.trim() ? value.trim() : undefined;

const statements = (value: unknown): string[] | undefined =>
  Array.isArray(value)
    ? [...new Set(value.map((s) => tidy(text(s) ?? "", LIMITS.statement)).filter(Boolean))].slice(0, LIMITS.unconfirmed)
    : undefined;

export async function newsletterCall(host: NewsletterHost, key: NewsletterKey, name: string, input: unknown): Promise<Outcome> {
  const { deps } = host;
  const args = (input && typeof input === "object" && !Array.isArray(input) ? input : {}) as Record<string, unknown>;
  const place: Place = { platform: "The platform", app: deps.appUrl, timeZone: "UTC" };
  try {
    const [policy, member] = await Promise.all([readNewsletterPolicy(deps.db, key.workspace_id, deps.appUrl), isMember(deps.db, key)]);
    // Clients can call a cached tool after its listing disappears. Gate it
    // before opening a provider account or reading any mailbox content.
    if (!policy.enabled || !member || (host.openAiOAuth && !policy.chatgpt) ||
      (name === "newsletter_unsubscribe" && !policy.removals)) {
      return refuse(name, { ok: false, code: "not_enabled" }, place);
    }
    if (name === "newsletter_unsubscribe" && !key.scopes.includes("read:email")) {
      return refuse(name, { ok: false, code: "no_access" }, place);
    }
    const accounts = await accountsForApp(deps, policy, key.workspace_id, key.id, { fresh: name === "newsletter_list" });
    if (!accounts.length) return refuse(name, { ok: false, code: "not_connected" }, place);
    // Reading, results and stopping something never depend on the plan.
    if (!["newsletter_list", "newsletter_read", "newsletter_cancel"].includes(name)) {
      const allowed = await host.planAllows();
      if (allowed === false) return refuse(name, { ok: false, code: "plan_required" }, place);
      if (allowed === null) return refuse(name, { ok: false, code: "platform_unavailable" }, { ...place, platform: "MCPEmails" });
    }
    return await run(host, policy, key, accounts, name, args, place);
  } catch (error) {
    console.error("[newsletters] call failed:", name, error instanceof Error ? error.message : "error");
    return refuse(name, { ok: false, code: "unknown_outcome" }, { ...place, platform: "MCPEmails" });
  }
}

async function run(
  host: NewsletterHost, policy: NewsletterPolicy, key: NewsletterKey, accounts: AccountView[], name: string,
  args: Record<string, unknown>, place: Place,
): Promise<Outcome> {
  const { deps } = host;
  const actor: Actor = { workspaceId: key.workspace_id, userId: key.created_by ?? null, app: { keyId: key.id, name: appName(key) } };
  const access = accounts.map((a) => a.id);
  const newsletter = text(args.newsletter_id) ?? "";
  // One account: its name and time zone fit every sentence. Several: the view says which one it is.
  if (accounts.length === 1) Object.assign(place, { platform: accounts[0].platform.name, timeZone: accounts[0].timeZone });

  // Reads and withdrawals must still work if entitlement lookup fails.
  // The other operations have already passed their plan check.
  async function forApp(view: NewsletterView): Promise<NewsletterView> {
    if (!view.can.edit || (name !== "newsletter_read" && name !== "newsletter_cancel")) return view;
    const allowed = await host.planAllows().catch(() => null);
    if (allowed) return view;
    return { ...view, can: { ...view.can, edit: false }, editBlockedBy: allowed === false ? "plan" : "unknown" };
  }

  const answer = async <T extends { view: NewsletterView }>(
    result: Answer<T>, say: (view: NewsletterView, all: T) => Told, extra: (all: T) => Partial<NewsletterAnswer> = () => ({}),
  ): Promise<Outcome> => {
    if (!result.ok) {
      const about = newsletter ? await placeOf(deps, key.workspace_id, access, newsletter) : null;
      return refuse(name, result as Refusal, about ?? place);
    }
    const all = result as T;
    return tell(await forApp(all.view), deps, say(all.view, all), extra(all));
  };

  switch (name) {
    case "newsletter_list":
      return await overview(deps, key, accounts, access);

    case "newsletter_read": {
      const request = text(args.request_id);
      if (request) {
        const open = await openRequest(deps, policy, key.workspace_id, access, request);
        // A removal holds names, addresses and words from emails: only for an app that may read email.
        if (!open || ("kind" in open && open.kind === "unsubscribe" && !key.scopes.includes("read:email"))) {
          return refuse(name, { ok: false, code: "not_found" }, place);
        }
        if (!("kind" in open)) return refuse(name, open, place);
        if (open.kind === "unsubscribe") return tellRemoval(open.view, deps, accounts);
        return tell(await forApp(open.view), deps, standing(open.view));
      }
      return await answer(
        await readNewsletter(deps, policy, key.workspace_id, access, newsletter),
        (view) => ({ ...standing(view), whole: true }),
        ({ view }) => ({
          ...(view.body !== null ? { body: view.body } : { text: view.content?.text ?? "" }),
          edited_in_platform: view.editedThere,
        }),
      );
    }

    case "newsletter_create":
      return await answer(
        await createNewsletter(deps, policy, actor, access, {
          accountId: text(args.account_id), listId: text(args.list_id) ?? "", partId: text(args.part_id) ?? null,
          subject: text(args.subject) ?? "", previewText: text(args.preview_text), body: text(args.body), html: text(args.html),
          from: text(args.from), language: text(args.language), unconfirmed: statements(args.unconfirmed),
        }),
        (view, { existed }) => ({
          first: existed && !isOpen(view.status)
            ? `${standing(view).first} No second one was made.`
            : existed
            ? `Nothing is sent or scheduled. This draft was already in ${view.platform.name}, so no second one was made.`
            : `Nothing is sent or scheduled. Saved as a draft in ${view.platform.name}.`,
          next: `The whole newsletter: ${viewUrl(deps, view)}`,
        }),
        ({ existed }) => ({ already_existed: existed }),
      );

    case "newsletter_update": {
      const change: DraftChange = { replacePlatformEdits: args.replace_platform_edits === true };
      for (const [from, to] of [["subject", "subject"], ["body", "body"], ["html", "html"], ["from", "from"], ["language", "language"], ["list_id", "listId"]] as const) {
        const value = text(args[from]);
        if (value) change[to] = value;
      }
      // An empty preview text is a choice; an empty subject is a slip.
      if (typeof args.preview_text === "string") change.previewText = args.preview_text;
      const part = text(args.part_id);
      if (part) change.partId = part.toLowerCase() === "all" ? null : part;
      change.unconfirmed = statements(args.unconfirmed);
      return await answer(
        await updateNewsletter(deps, policy, actor, access, newsletter, change),
        (view, { changed, withdrawn }) => ({
          first: !changed.length
            ? "Nothing is sent or scheduled. The draft was already like this."
            : `Nothing is sent or scheduled. Changed: ${changed.map((c) => c === "unconfirmed" ? "what is marked as not confirmed" : c.replace("_", " ")).join(", ")}.` +
              (withdrawn ? " The earlier request for approval was withdrawn, so a new one is needed." : ""),
          next: `The whole newsletter: ${viewUrl(deps, view)}`,
        }),
        ({ changed, withdrawn }) => ({ changed, request_withdrawn: withdrawn }),
      );
    }

    case "newsletter_test": {
      const to = await testAddress(host, key, text(args.inbox_id));
      if (!to) {
        return plain(
          "No test was made. " + (args.inbox_id
            ? "This app has no such inbox. inbox_list shows the ones it may use."
            : `A test goes only to an inbox the user has connected, and there is none. It can also be sent from this page: ${deps.appUrl}/newsletters/${newsletter}`),
          "no_inbox",
        );
      }
      return await answer(
        await testNewsletter(deps, policy, actor, access, newsletter, to),
        (view) => ({ first: `The list got nothing. ${view.platform.name} accepted a test addressed only to ${to}. ${stateLine(view)}` }),
      );
    }

    case "newsletter_schedule":
      return await answer(
        await askToSchedule(deps, policy, actor, access, newsletter, args.send_at),
        (view, { notAskedBecause }) => notAskedBecause
          ? {
            first: `No approval was requested and nothing is scheduled. ${problemText({ code: notAskedBecause, detail: null }, placeFor(view, deps))}`,
            next: `The draft is saved. The user can schedule it in ${view.platform.name}${view.editUrl ? `: ${view.editUrl}` : "."}`,
          }
          : standing(view),
        ({ notAskedBecause }) => notAskedBecause ? { not_asked_because: notAskedBecause } : {},
      );

    case "newsletter_cancel":
      return await answer(
        await cancelNewsletter(deps, policy, actor, access, newsletter),
        (view, { was, checked }) => ({
          // Said only after the platform itself showed that it is not going out.
          first: !checked
            ? `The request for approval is withdrawn. ${view.platform.name} did not answer, so it is not certain whether somebody scheduled it there.`
            : view.status === "gone"
            ? `Nothing will be sent. The newsletter no longer exists in ${view.platform.name}.`
            : was === "scheduled"
            ? `Nothing went to the list. ${view.platform.name} confirmed that the schedule is cancelled. The draft stays.`
            : "Nothing went to the list. The approval request was withdrawn. The draft stays.",
        }),
      );

    case "newsletter_unsubscribe": {
      const accountId = text(args.account_id);
      const listId = text(args.list_id) ?? "";
      const available = accounts.filter((a) => !accountId || accountId === a.id);
      if (!available.length) return refuse(name, { ok: false, code: "not_connected" }, place);
      const matches = available.filter((a) => a.lists.some((l) => l.id === listId));
      if (matches.length > 1) return refuse(name, { ok: false, code: "ambiguous_list" }, place);
      if (!matches.length) return refuse(name, { ok: false, code: "unknown_list" }, place);
      const ids = [...new Set((Array.isArray(args.message_ids) ? args.message_ids : []).flatMap((m) => text(m) ?? []))].slice(0, 20);
      const mails = (ids.length ? await host.emails(text(args.inbox_id) ?? "", ids) : [])
        .filter((m) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(m.address));
      if (!ids.length || mails.length < ids.length) {
        return plain(
          `Nobody was removed, and no approval was requested. ${count(ids.length - mails.length)} of these emails could not be read. ` +
            "Message ids come from email_read, together with the inbox they are in.",
          "unreadable_email",
        );
      }
      const leavers = mails.map((m) => ({ name: tidy(m.name ?? "", 120), email: m.address, quote: tidy(ownWords(m.text), 300) }));
      const asked = await askForRemoval(deps, policy, actor, [matches[0].id], listId, leavers);
      return asked.ok ? tellRemoval((asked as { view: RemovalView }).view, deps, accounts) : refuse(name, asked as Refusal, place);
    }
  }
  return refuse(name, { ok: false, code: "not_found" }, place);
}

/** The inbox that was named, else the user's own, else the last one used, else the first. Only ones this app may use. */
async function testAddress(host: NewsletterHost, key: NewsletterKey, named: string | undefined): Promise<string | null> {
  const { db } = host.deps;
  const [inboxes, own, last] = await Promise.all([
    host.inboxes(),
    db.from("users").select("email").eq("id", key.created_by).maybeSingle(),
    db.from("newsletters").select("test_to").eq("workspace_id", key.workspace_id).not("test_to", "is", null)
      .order("test_at", { ascending: false }).limit(1),
  ]);
  const same = (a: string, b: string | null | undefined) => a.toLowerCase() === b?.toLowerCase();
  if (named) return inboxes.find((i) => i.id === named || same(i.address, named))?.address ?? null;
  const usable = (address: string | null | undefined) => inboxes.find((i) => same(i.address, address))?.address;
  return usable(own.data?.email) ?? usable(last.data?.[0]?.test_to) ?? inboxes[0]?.address ?? null;
}

// ── One newsletter, told ────────────────────────────────────────────────────

interface Told {
  /** What has and has not happened. Comes first, and is safe to read aloud. */
  first: string;
  next?: string;
  /** The text of the newsletter itself comes along. */
  whole?: boolean;
}

const tidy = (value: string, most: number) => neutralizeText(value).replace(/\s+/g, " ").trim().slice(0, most);

/** Where the thread under a reply starts: a ruled line, or "On ... wrote:" in the languages of our customers. */
const THREAD =
  /\n\s*(?:-{2,}\s*(?:original message|forwarded)|_{10,}|(?:on|den|am|le|el|em|il)\b[^\n]{5,200}(?:wrote|skrev|schrieb|écrit|escribió|escreveu|scritto)[^\n]{0,80}:)/i;

/** The part a person wrote now, without the thread under it. */
const ownWords = (mail: string) => mail.split(/\r?\n/).filter((l) => !/^\s*>/.test(l)).join("\n").split(THREAD)[0];

/** The first words of the text itself: the business name and the subject above it are on the card already. */
function excerptOf(view: NewsletterView): string {
  const lines = (view.content?.text ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
  const known = [view.from.name, view.accountName, view.subject].map((k) => k.toLowerCase());
  while (lines.length > 1 && known.includes(lines[0].toLowerCase())) lines.shift();
  return lines.join("\n").slice(0, 400);
}

const viewUrl = (deps: Deps, view: NewsletterView) => `${deps.appUrl}/newsletters/${view.id}`;
const placeFor = (view: NewsletterView, deps: Deps): Place =>
  ({ platform: view.platform.name, app: deps.appUrl, timeZone: view.timeZone, editUrl: view.editUrl });
const at = (iso: string | null, view: { timeZone: string }) => iso ? timeLabel(new Date(iso), view.timeZone) : null;
const audience = (view: NewsletterView) => view.list.audienceUnknown ? "audience unknown" : [view.list.name, view.list.partName].filter(Boolean).join(", ") || "unclear";

const stateLine = (view: NewsletterView) =>
  view.status === "waiting_for_approval" ? "The newsletter still waits for approval." : "The newsletter is still a draft.";

/** Where a newsletter stands, in words that cannot be read as more than what is known. */
export function standing(view: NewsletterView): Told {
  const platform = view.platform.name;
  switch (view.status) {
    case "draft":
      return { first: `Not sent and not scheduled. It is a draft in ${platform}.` };
    case "waiting_for_approval":
      return {
        first: "Not scheduled and not sent. It waits for approval.",
        next: `An owner or admin of the workspace approves here, signed in. A yes in the chat does not count.`,
      };
    case "scheduled":
      return { first: `Not sent yet. ${platform} sends it ${at(view.sendAt, view)}.` + (view.decided?.by ? ` Approved by ${view.decided.by}.` : "") };
    case "sending":
      return { first: `${platform} is sending it now and has not reported the result yet.` };
    case "sent":
      return { first: `Sent ${at(view.sentAt, view)}.${view.totals ? ` ${results(view)}` : ` ${platform} has no results yet.`}` };
    case "rejected":
      return {
        first: `Not sent. ${view.decided?.by ?? "An owner or admin"} said no.${view.decided?.note ? ` The reason: "${view.decided.note}"` : ""} The draft stays.`,
      };
    case "expired":
      return { first: "Not sent. Nobody approved it in time, so the request has closed. The draft stays and needs a new send time." };
    case "cancelled":
      return { first: "The list send was cancelled. The draft stays." };
    case "gone":
      return { first: `It no longer exists in ${platform}.` };
    case "unknown":
      return view.problems.some((p) => p.code === "stopped")
        ? { first: `It was stopped on its way out in ${platform}. Some people may already have it, and the others did not get it.` }
        : { first: `Not confirmed. ${platform} has not said clearly whether this newsletter is scheduled.` };
  }
}

function results(view: NewsletterView): string {
  const t = view.totals!;
  const said = [
    t.delivered !== undefined && `${count(t.delivered)} delivered${t.recipients !== undefined ? ` of ${count(t.recipients)}` : ""}`,
    t.clicked !== undefined && `${count(t.clicked)} clicked a link`, t.unsubscribed !== undefined && `${count(t.unsubscribed)} unsubscribed`,
    t.bounced !== undefined && `${count(t.bounced)} bounced`, t.complaints !== undefined && `${count(t.complaints)} reported it as spam`,
  ].filter(Boolean);
  return said.length ? `${view.platform.name} reports ${said.join(", ")}, as of ${at(t.asOf, view)}. Opens are not tracked.` : `${view.platform.name} has no results yet.`;
}

/** States that change outside the chat, without a word to the AI app. */
const MOVES_ON: readonly string[] = ["waiting_for_approval", "scheduled", "sending", "unknown"];

/** Without this a model repeats an old state when it is asked "did it go out?". */
const lookAgain = (deps: Deps, zone: string, id: "newsletter_id" | "request_id") =>
  `This was checked at ${zonedIso(deps.now(), zone).slice(11, 16)}. People decide outside the chat, so read it again with newsletter_read (${id}) before you answer whether it was approved${id === "newsletter_id" ? ", scheduled or sent" : ""}.`;

const PRACTICE_NOTE = "Practice simulates newsletter tests and list sends. Practice newsletters never reach a real inbox.";

function tell(raw: NewsletterView, deps: Deps, told: Told, extra: Partial<NewsletterAnswer> = {}): Outcome {
  const view = neutralizeDeep(raw);
  const zone = view.timeZone;
  const iso = (value: string | null) => value ? zonedIso(new Date(value), zone) : null;
  const place = placeFor(view, deps);
  const problems = view.problems.map((p) => ({ code: p.code, blocks: p.blocks, text: problemText(p, place) }));
  const words = view.content?.text.split(/\s+/).filter(Boolean).length ?? 0;
  const review = view.requestId && view.asked ? `${deps.appUrl}/approvals/${view.requestId}` : null;
  const decideBy = view.decideBy ?? view.sendAt;
  const waiting = view.status === "waiting_for_approval";
  const structured: NewsletterAnswer = {
    schema_version: NEWSLETTER_ANSWER_VERSION, card: "newsletter", kind: "newsletter",
    sent_to_list: view.status === "sent", status: view.status, say: told.first, checked_at: zonedIso(deps.now(), zone),
    newsletter_id: view.id, revision: view.content?.hash.slice(0, 16) ?? "", platform: view.platform, account_name: view.accountName, time_zone: zone,
    list: { name: view.list.name, audience_unknown: !!view.list.audienceUnknown, part_name: view.list.partName, people: view.list.people, people_when_asked: view.list.asked },
    from: { name: view.from.name, email: view.from.email }, subject: view.subject, preview_text: view.previewText,
    excerpt: excerptOf(view), words, facts_to_check: view.facts,
    links: view.links.map(({ label, host, url }) => ({ label, host, url })), pictures_to_add: view.picturesToAdd,
    checks: !view.content || view.editBlockedBy === "external" ? null : { unsubscribe_link: view.checks.unsubscribeLink, postal_address: view.checks.postalAddress, verified_sender: view.checks.verifiedSender },
    problems, send_at: iso(view.sendAt), send_at_label: at(view.sendAt, view), sent_at_label: at(view.sentAt, view),
    test: view.test && { to: view.test.to, at: iso(view.test.at)!, at_label: at(view.test.at, view)!, current: view.test.current },
    approval: review && decideBy
      ? {
        review_url: review, expires_at: iso(decideBy)!, expires_at_label: at(decideBy, view)!,
        decided_at_label: at(view.decided?.at ?? null, view), note: view.decided?.note ?? null,
      }
      : null,
    cancel_until_label: at(view.cancelUntil, view),
    totals: view.totals && {
      recipients: view.totals.recipients, delivered: view.totals.delivered, clicked: view.totals.clicked, unsubscribed: view.totals.unsubscribed,
      bounced: view.totals.bounced, complaints: view.totals.complaints, as_of_label: at(view.totals.asOf, view)!,
    },
    edit_url: view.editUrl, view_url: viewUrl(deps, view),
    ...(view.editBlockedBy ? { edit_blocked_by: view.editBlockedBy } : {}),
    can: { edit: !!view.can.edit && isOpen(view.status), test: view.can.test, approve: waiting && !problems.some((p) => p.blocks), cancel: view.can.cancel },
    ...extra,
  };

  const editNote = structured.can.edit
    ? "This saved draft is editable. No change is needed to verify this." + (waiting ? " Editing will withdraw the approval request." : "")
    : view.editBlockedBy === "external" ? `This newsletter can only be edited in ${view.platform.name}.`
    : view.editBlockedBy === "platform_edit" ? "The platform copy changed. Replacing those edits needs your permission."
    : view.editBlockedBy === "plan" ? "Editing is unavailable on the current MCPEmails plan."
    : view.editBlockedBy === "busy" || view.editBlockedBy === "unknown" ? "Editability could not be confirmed. Check again with newsletter_read."
    : null;
  const lines = [
    told.first,
    view.platform.key === "practice" && PRACTICE_NOTE,
    editNote,
    `Newsletter: ${view.id}`,
    `To: ${audience(view)}, ${people(view.list.people)}`,
    `From: ${view.from.name} (${view.from.email})`,
    `Subject: ${view.subject}`,
    // The display text can omit the HTML footer. External campaigns have no checked HTML here.
    structured.checks &&
      `HTML checks (including platform placeholders): unsubscribe link ${view.checks.unsubscribeLink ? "found" : "not found"}, ` +
      `postal address ${view.checks.postalAddress ? "found" : "not found"}. ` +
      `Sender verification: ${view.checks.verifiedSender === null ? "unknown" : view.checks.verifiedSender ? "verified" : "not verified"}.`,
    view.previewText && `Preview text: ${view.previewText}`,
    view.sendAt && view.status !== "sent" && `Send time: ${at(view.sendAt, view)}`,
    ...problems.map((p) => (p.blocks ? "Has to be fixed: " : "Worth a look: ") + p.text),
    view.changed.length > 0 && `Changed since approval was asked for: ${view.changed.join(", ")}`,
    view.picturesToAdd.length > 0 && `Pictures without an address: ${view.picturesToAdd.join(", ")}`,
    view.status !== "sent" && view.facts.length > 0 && `Values to review in the draft: ${view.facts.map((f) =>
      `${f.kind} “${f.text}”${f.context ? ` in “${f.context}”` : ""}`
    ).join("; ")}`,
    view.links.length > 0 && `Links: ${view.links.map((l) => l.url).join(" ; ")}`,
    view.test && `${view.platform.name} accepted the last test for ${view.test.to}, ${at(view.test.at, view)}${view.test.current ? "" : ", before the latest change"}. This does not confirm inbox delivery.`,
    told.next,
    waiting && review,
    waiting && decideBy && `The request closes ${at(decideBy, view)}.`,
    view.status === "scheduled" && view.cancelUntil && `It can be cancelled until ${at(view.cancelUntil, view)}.`,
    view.status === "unknown" && view.editUrl && `Check in ${view.platform.name}: ${view.editUrl}`,
    MOVES_ON.includes(view.status) && lookAgain(deps, zone, "newsletter_id"),
    told.whole && `\nThe text${view.body !== null ? ", in Markdown" : ""}:\n${view.body ?? view.content?.text ?? ""}`,
  ];
  return {
    result: { content: [{ type: "text", text: lines.filter(Boolean).join("\n") }], structuredContent: structured as unknown as Record<string, unknown> },
    logStatus: "success", logErrorCode: null,
  };
}

// ── A request to take people off a list, told ───────────────────────────────

function tellRemoval(raw: RemovalView, deps: Deps, accounts: AccountView[]): Outcome {
  const view = neutralizeDeep(raw);
  const zone = accounts.find((a) => a.platform.key === view.platform.key)?.timeZone ?? "UTC";
  const place = `${view.listName} in ${view.platform.name}`;
  const status = view.status === "done" || view.status === "rejected" || view.status === "waiting_for_approval" || view.status === "unknown"
    ? view.status : "expired";
  const say = removalText(view, status, place);
  const review = `${deps.appUrl}/approvals/${view.requestId}`;
  const structured: RemovalAnswer = {
    schema_version: NEWSLETTER_ANSWER_VERSION, card: "newsletter", kind: "unsubscribe", sent_to_list: false, status, say,
    removed: status === "done" && view.removed > 0, removed_count: view.removed, not_found_count: view.notFound, untrusted_content: true,
    checked_at: zonedIso(deps.now(), zone), request_id: view.requestId, platform: view.platform, list: { name: view.listName }, people: view.people,
    review_url: review, expires_at_label: timeLabel(new Date(view.decideBy), zone),
    can: { test: false, approve: status === "waiting_for_approval", cancel: false },
  };
  const lines = [
    say,
    ...view.people.map((p) => `${p.name ? `${p.name}, ` : ""}${p.email}: "${p.quote}"`),
    ...(status === "waiting_for_approval"
      ? ["An owner or admin of the workspace approves here, signed in. A yes in the chat does not count.", review, `Request: ${view.requestId}`]
      : []),
    ...(MOVES_ON.includes(status) ? [lookAgain(deps, zone, "request_id")] : []),
  ];
  return {
    result: { content: [{ type: "text", text: lines.join("\n") }], structuredContent: structured as unknown as Record<string, unknown> },
    logStatus: "success", logErrorCode: null,
  };
}

/** Who was taken off so far is always said, also when the request ended before everybody was. */
function removalText(view: RemovalView, status: RemovalAnswer["status"], place: string): string {
  const off = `${people(view.removed)} ${view.removed === 1 ? "was" : "were"} removed`;
  const absent = view.notFound ? ` ${people(view.notFound)} ${view.notFound === 1 ? "was" : "were"} not on the list.` : "";
  const no = `${view.decided?.by ?? "An owner or admin"} said no.${view.decided?.note ? ` The reason: "${view.decided.note}"` : ""}`;
  switch (status) {
    case "done":
      return view.removed ? `Done. ${view.platform.name} took ${people(view.removed)} off ${view.listName}.${absent}`
        : `Nobody was removed. ${view.platform.name} found none of them on ${view.listName}.`;
    case "rejected":
      return view.removed ? `${off} before the request ended. ${no} The others are still on the list.` : `Nobody was removed. ${no}`;
    case "expired":
      return view.removed ? `${off}. Then the request closed, so the others are still on the list.` : "Nobody was removed. The request is closed.";
    case "unknown":
      return `Not finished yet. ${view.platform.name} is taking people off ${view.listName}: ${count(view.removed)} of ${count(view.count)} so far.`;
    case "waiting_for_approval":
      return view.removed ? `${off}. The others wait for approval: ${people(view.count)} on ${place}.`
        : `Nobody is removed yet. It waits for approval to take ${people(view.count)} off ${place}.`;
  }
}

// ── The overview ────────────────────────────────────────────────────────────

async function overview(deps: Deps, key: NewsletterKey, accounts: AccountView[], access: string[]): Promise<Outcome> {
  const rows = await listNewsletters(deps, key.workspace_id, { access, recent: true, limit: 15 });
  const zone = accounts[0].timeZone;
  const now = deps.now();
  const several = accounts.length > 1;
  const structured = neutralizeDeep({
    status: "connected", sent_to_list: false, say: "Nothing was changed.",
    now: zonedIso(now, zone), now_label: timeLabel(now, zone), time_zone: zone,
    accounts: accounts.map((a) => ({
      account_id: a.id, platform: a.platform.name, account_name: a.accountName, time_zone: a.timeZone,
      ...(a.status === "expired" ? { needs_reconnect: true } : {}),
      schedule_blockers: [
        ...(!a.canSchedule ? ["drafts_only"] : []),
        ...(a.schedulingBlockedBy ? [a.schedulingBlockedBy] : []),
      ],
      can_schedule: a.status === "active" && a.canSchedule && !a.schedulingBlockedBy,
      lists: a.lists.map((l) => ({
        list_id: l.id, name: l.name, people: l.people,
        parts: l.parts.map((p) => ({ part_id: p.id, kind: p.kind, name: p.name, people: p.people })), ...(l.partsCut ? { more_parts: true } : {}),
      })),
      senders: a.senders.map((s) => ({ email: s.email, name: s.name, verified: s.verified })),
    })),
    newsletters: rows.map((r) => ({
      newsletter_id: r.id, subject: r.subject, status: r.status, ...(r.stopped ? { stopped: true } : {}), list: [r.listName, r.partName].filter(Boolean).join(", ") || null, people: r.people,
      platform: r.platform.name, audience_unknown: !!r.audienceUnknown,
      updated_at: r.madeHere && r.updatedAt ? zonedIso(new Date(r.updatedAt), zone) : null,
      last_test_at: r.testAt ? zonedIso(new Date(r.testAt), zone) : null,
      ...(r.status === "sent" ? { sent_at: r.sentAt && zonedIso(new Date(r.sentAt), zone) } : r.sendAt ? { send_at: zonedIso(new Date(r.sendAt), zone) } : {}),
      ...(r.note ? { reason: r.note } : {}), ...(r.madeHere ? {} : { made_in_platform: true }),
    })),
    newsletters_page: `${deps.appUrl}/dashboard/newsletters`,
  });
  const lines = [
    "Nothing was changed.",
    `Now: ${structured.now_label}`,
    accounts.some((a) => a.platform.key === "practice") && PRACTICE_NOTE,
    ...structured.accounts.flatMap((a) => [
      `\n${a.platform}, ${a.account_name}${several ? ` (account_id ${a.account_id})` : ""}: ` +
        (a.needs_reconnect ? "no longer connected. An owner or admin can reconnect it on the Newsletters page."
          : a.can_schedule ? "drafts, and scheduling after approval."
          : a.schedule_blockers.includes("platform_plan") ? `drafts only. The ${a.platform} plan does not support scheduling. MCPEmails settings alone cannot enable it.`
          : "drafts only."),
      ...a.lists.flatMap((l) => [
        `- List ${l.name}: ${people(l.people)} (list_id ${l.list_id})`,
        ...l.parts.map((p) => `  - ${p.kind === "tag" ? "Tag" : "Segment"} ${p.name}: ${people(p.people)} (part_id ${p.part_id})`),
      ]),
      `- Senders: ${a.senders.map((s) => s.email + (s.verified === false ? " (not verified)" : "")).join(", ") || "the list's own"}`,
    ]),
    structured.newsletters.length > 0 && "\nRecent newsletters (changing a subject or reference code does not prevent duplicate delivery):",
    ...structured.newsletters.map((n) =>
      `- ${n.subject || "No subject"}: ${"stopped" in n ? "stopped on its way out, some people may have it" : n.status.replaceAll("_", " ")}${"sent_at" in n && n.sent_at ? `, ${n.sent_at}` : "send_at" in n && n.send_at ? `, ${n.send_at}` : ""}` +
      `${n.audience_unknown ? ", audience unknown" : n.list ? `, to ${n.list}` : ""} on ${n.platform}` +
      `${n.updated_at ? `, updated ${n.updated_at}` : ""}` +
      `${n.last_test_at ? `, separate test accepted ${n.last_test_at}` : ""} (${n.newsletter_id})`),
    `\nNewsletters page: ${structured.newsletters_page}`,
  ];
  return {
    result: { content: [{ type: "text", text: lines.filter(Boolean).join("\n") }], structuredContent: structured },
    logStatus: "success", logErrorCode: null,
  };
}

// ── No ──────────────────────────────────────────────────────────────────────

const NOTHING: Record<string, string> = {
  newsletter_create: "Nothing was saved.",
  newsletter_update: "Nothing was changed.",
  newsletter_test: "No test was made, and the list got nothing.",
  newsletter_schedule: "No approval was requested, and nothing is scheduled.",
  newsletter_cancel: "Not cancelled.",
  newsletter_unsubscribe: "Nobody was removed, and no approval was requested.",
};

/** Codes with a first sentence of their own, because "nothing" is not certain or not the point. */
const UNSURE: Partial<Record<RefusalCode, string>> = {
  made_on_platform: "", unknown_outcome: "Not confirmed.", half_saved: "Not everything is confirmed as saved.", being_changed: "", nothing_to_cancel: "",
};

const STATUS: Partial<Record<RefusalCode, string>> = {
  not_connected: "not_connected", plan_required: "plan_required", reconnect: "reconnect", is_sent: "sent", is_sending: "sending",
  is_scheduled: "scheduled", unknown_outcome: "unknown", stopped: "unknown", gone: "gone", nothing_to_cancel: "draft",
};

function refuse(tool: string, refusal: Refusal, place: Place): Outcome {
  const r = neutralizeDeep(refusal);
  // "Nothing was saved" would be a guess when nobody knows.
  const first = r.code in UNSURE ? UNSURE[r.code] : NOTHING[tool] ?? "";
  return plain([first, refusalText(r, place)].filter(Boolean).join(" "), r.code, STATUS[r.code] ?? "refused", r.code === "is_sent");
}

function plain(sentence: string, code: string, status = "refused", sent = false): Outcome {
  const say = neutralizeText(sentence);
  return {
    result: {
      content: [{ type: "text", text: say }], structuredContent: { status, sent_to_list: sent, error_code: code, say }, isError: true,
      _meta: { error_code: `newsletter_${code}` },
    },
    logStatus: "error", logErrorCode: `newsletter_${code}`,
  };
}

/** The platform's name, zone and edit link for a refusal about one newsletter. */
async function placeOf(deps: Deps, workspace: string, access: string[], id: string): Promise<Place | null> {
  const row = (await listNewsletters(deps, workspace, { access, recent: true, limit: 200 })).find((r) => r.id === id);
  return row ? { platform: row.platform.name, app: deps.appUrl, timeZone: row.timeZone, editUrl: row.editUrl } : null;
}
