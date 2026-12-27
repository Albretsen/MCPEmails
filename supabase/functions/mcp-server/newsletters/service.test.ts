import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { approveNewsletter, approveRemoval, connectAccount, openRequest, rejectRequest, saveSettings } from "./core.ts";
import type { NewsletterAnswer, RemovalAnswer } from "./answers.ts";
import { readNewsletterPolicy } from "./rollout.ts";
import { newsletterCall, newsletterListing } from "./service.ts";
import type { NewsletterHost, NewsletterKey, Outcome } from "./service.ts";
import { isNewsletterTool, newsletterTools } from "./tools.ts";
import type { RefusalCode } from "./views.ts";
import { problemText, refusalText } from "./words.ts";
import { OWNER, POLICY, world, WORKSPACE } from "./database-fake.ts";

type World = Awaited<ReturnType<typeof world>>;

const KEY: NewsletterKey = {
  id: "33333333-3333-4333-8333-333333333333", workspace_id: WORKSPACE, created_by: OWNER.userId, name: "OAuth: Claude (2)", scopes: ["read:email"],
};
const DRAFT = {
  list_id: "regulars", subject: "New bread on Friday", preview_text: "Rye, baked slowly.", language: "en",
  body: "# New bread\n\nWe have a **new rye** from Friday 8 January, for 65 kr.\n\n[See the bread](https://harbourlane.example/bread)",
};
const FRIDAY = "2027-01-08T09:00:00+01:00";

function host(w: World, more: Partial<NewsletterHost> = {}): NewsletterHost {
  return {
    openAiOAuth: false, deps: w.deps, planAllows: () => Promise.resolve(true),
    inboxes: () => Promise.resolve([{ id: "i1", address: "orders@harbourlane.example" }, { id: "i2", address: "maria@example.test" }]),
    emails: () => Promise.resolve([]), ...more,
  };
}
const call = (w: World, tool: string, args: unknown, more: Partial<NewsletterHost> = {}) => newsletterCall(host(w, more), KEY, tool, args);
const say = (o: Outcome) => o.result.content[0].text;
const data = (o: Outcome) => o.result.structuredContent as unknown as NewsletterAnswer;
const why = (o: Outcome) => o.result.structuredContent.error_code;

async function draft(w: World, change: Record<string, unknown> = {}) {
  const o = await call(w, "newsletter_create", { ...DRAFT, ...change });
  assertEquals(o.result.isError, undefined, say(o));
  return data(o);
}
async function approve(w: World, requestId: string) {
  const open = await openRequest(w.deps, POLICY, WORKSPACE, null, requestId);
  if (!open || !("kind" in open) || open.kind !== "send") throw new Error("no request");
  const v = open.view;
  const done = await approveNewsletter(w.deps, POLICY, OWNER, { requestId }, {
    hash: v.content!.hash, people: v.list.people, sendAt: v.sendAt!, listConfirmed: true,
  });
  assert(done.ok);
}

Deno.test("the tools are shown only where newsletters are on and an account is connected", async () => {
  const w = await world();
  const names = async (key = KEY, openAi = false) =>
    (await newsletterListing(w.db, await readNewsletterPolicy(w.db, WORKSPACE, w.deps.appUrl), key, openAi)).map((t) => t.name);
  assertEquals((await names()).length, 8);
  assertEquals((await names({ ...KEY, scopes: [] })).includes("newsletter_unsubscribe"), false);
  assertEquals(await names({ ...KEY, created_by: null }), []);
  assertEquals(await names({ ...KEY, created_by: "44444444-4444-4444-8444-444444444444" }), []);
  assertEquals(await names(KEY, true), []);
  const rollout = w.db.rows("newsletter_rollout")[0];
  Object.assign(rollout, { chatgpt: true, removals: false });
  w.db.tables.newsletter_connections = [];
  // ChatGPT keeps one list of tools for good, so it sees them before an account is connected. Others do not.
  assertEquals([(await names(KEY, true)).length, await names()], [7, []]);
  rollout.enabled = false;
  assertEquals(await names(KEY, true), []);
  assertEquals(why(await call(w, "newsletter_list", {})), "not_enabled");
});

Deno.test("cached newsletter calls respect rollout and mail access before reading messages", async () => {
  const w = await world();
  const rollout = w.db.rows("newsletter_rollout")[0];
  Object.assign(rollout, { chatgpt: false, removals: false });
  const args = { list_id: "regulars", inbox_id: "i1", message_ids: ["m1"] };
  let reads = 0;
  const emails = () => { reads++; return Promise.resolve([]); };
  assertEquals(why(await call(w, "newsletter_list", {}, { openAiOAuth: true })), "not_enabled");
  assertEquals(why(await call(w, "newsletter_unsubscribe", args, { emails })), "not_enabled");
  Object.assign(rollout, { chatgpt: true, removals: true });
  assertEquals((await call(w, "newsletter_list", {}, { openAiOAuth: true })).logStatus, "success");
  const denied = await newsletterCall(host(w, { emails }), { ...KEY, scopes: [] }, "newsletter_unsubscribe", args);
  assertEquals(why(denied), "no_access");
  assertEquals(reads, 0);
});

Deno.test("shared list IDs require the right account before any draft or mailbox read", async () => {
  const w = await world();
  const second = await connectAccount(w.deps, POLICY, OWNER, { platform: "practice", secret: { kind: "key", key: "other" }, canSchedule: true });
  assert(second.ok && second.id !== w.connection);
  let reads = 0;
  const emails = () => {
    reads++;
    return Promise.resolve([{ name: "Ola", address: "ola@example.test", text: "Please take me off the list." }]);
  };
  const args = { list_id: DRAFT.list_id, inbox_id: "i1", message_ids: ["m1"] };
  for (const [account_id, expected] of [[undefined, "ambiguous_list"], [crypto.randomUUID(), "not_connected"]] as const) {
    const result = await call(w, "newsletter_create", { ...DRAFT, account_id });
    assertEquals(why(result), expected);
    if (!account_id) assert(say(result).includes("account_id"));
    assertEquals(why(await call(w, "newsletter_unsubscribe", { ...args, account_id }, { emails })), expected);
  }
  assertEquals([reads, w.db.rows("newsletters").length, w.db.rows("newsletter_requests").length], [0, 0, 0]);
  await draft(w, { account_id: second.id });
  const request = await call(w, "newsletter_unsubscribe", { ...args, account_id: second.id }, { emails });
  assertEquals(request.logStatus, "success");
  assertEquals([reads, w.db.rows("newsletters")[0].connection_id, w.db.rows("newsletter_requests")[0].connection_id], [1, second.id, second.id]);
});

Deno.test("reading is marked as reading, and only that", () => {
  assertEquals(
    newsletterTools.map((t) => [t.name.slice(11), t.annotations.readOnlyHint, t.annotations.destructiveHint, t.annotations.openWorldHint]),
    [
      ["list", true, false, true], ["read", true, false, true], ["create", false, false, true], ["update", false, true, true],
      ["test", false, true, true], ["schedule", false, true, true], ["cancel", false, true, true], ["unsubscribe", false, true, true],
    ],
  );
  assert(isNewsletterTool("newsletter_list") && !isNewsletterTool("newsletter_send"));
  // Descriptions state facts. They do not steer the model or sell.
  for (const t of newsletterTools) assert(!/\b(always|never call|you must|make sure|upgrade)\b|—/i.test(t.description), t.name);
});

Deno.test("the overview names lists, parts, senders and the time there, and nobody on a list", async () => {
  const w = await world();
  const o = await call(w, "newsletter_list", {});
  const s = o.result.structuredContent as {
    now: string; now_label: string; accounts: { lists: { list_id: string; people: number; parts: { part_id: string }[] }[] }[];
  };
  assertEquals([s.now, s.now_label], ["2027-01-04T11:00:00+01:00", "Monday 4 January 2027, 11:00 (Europe/Oslo)"]);
  const regulars = s.accounts[0].lists.find((l: { list_id: string }) => l.list_id === "regulars");
  assertMatch(say(o), /Practice simulates newsletter tests and list sends/);
  assert(regulars);
  assertEquals([regulars.people, regulars.parts[0].part_id], [1842, "lunch"]);
  for (const words of ["list_id regulars", "part_id lunch", "hello@harbourlane.example", "Monday 4 January 2027"]) assert(say(o).includes(words), words);
  assert(!/@(?!harbourlane\.example)/.test(say(o)), "an address that is not a sender");
});

Deno.test("an external newsletter never claims that absent HTML and sender checks passed", async () => {
  const w = await world();
  const overview = await call(w, "newsletter_list", {});
  const rows = overview.result.structuredContent.newsletters as { newsletter_id: string; made_in_platform?: boolean }[];
  const external = rows.find((n) => n.made_in_platform);
  assert(external);
  const detail = await call(w, "newsletter_read", { newsletter_id: external.newsletter_id });
  assertEquals(data(detail).checks, null);
  assert(!say(detail).includes("HTML checks"));
});

Deno.test("a saved draft says first that nothing went out, in the text and in the data", async () => {
  const w = await world();
  const o = await call(w, "newsletter_create", DRAFT);
  const d = data(o);
  assertMatch(say(o), /^Nothing is sent or scheduled\. Saved as a draft in /);
  assertEquals([d.status, d.sent_to_list, d.say], ["draft", false, say(o).split("\n")[0]]);
  assertEquals([d.list.name, d.list.people, d.from.email], ["Regular customers", 1842, "hello@harbourlane.example"]);
  assertEquals(d.facts_to_check.map((f) => f.text), ["Friday 8 January", "65 kr"]);
  assertMatch(say(o), /Practice newsletters never reach a real inbox/);
  assertMatch(say(o), /unsubscribe link found, postal address found. Sender verification: verified/);
  assertEquals(d.view_url, `https://staging.mcpemails.com/newsletters/${d.newsletter_id}`);
  assertEquals(d.can, { edit: true, test: true, approve: false, cancel: false });
  for (const words of ["1,842 people", "Subject: New bread on Friday", "65 kr", "https://harbourlane.example/bread", d.view_url, d.newsletter_id]) {
    assert(say(o).includes(words), words);
  }
  // Asked twice: one newsletter.
  const again = await call(w, "newsletter_create", DRAFT);
  assertEquals([data(again).newsletter_id, data(again).already_existed], [d.newsletter_id, true]);
  assertMatch(say(again), /no second one was made/);
});

Deno.test("from asking to sent: each answer claims no more than the platform confirmed", async () => {
  const w = await world();
  const { newsletter_id } = await draft(w);
  const asked = await call(w, "newsletter_schedule", { newsletter_id, send_at: FRIDAY });
  const a = data(asked);
  assertMatch(say(asked), /^Not scheduled and not sent\. It waits for approval\./);
  assertEquals([a.status, a.sent_to_list, a.send_at], ["waiting_for_approval", false, FRIDAY]);
  assertEquals(a.send_at_label, "Friday 8 January 2027, 09:00 (Europe/Oslo)");
  assertEquals(a.can, { edit: true, test: true, approve: true, cancel: true });
  // The link stands alone on its line, whole, for apps that show only text.
  assert(say(asked).split("\n").includes(a.approval!.review_url));
  assert(!/\b(card|button|above|below)\b/i.test(say(asked)));

  await approve(w, a.approval!.review_url.split("/").pop()!);
  const scheduled = await call(w, "newsletter_read", { newsletter_id });
  assertMatch(say(scheduled), /^Not sent yet\. .+ sends it Friday 8 January 2027, 09:00 \(Europe\/Oslo\)\. Approved by Maria Example\./);
  assertEquals([data(scheduled).status, data(scheduled).sent_to_list], ["scheduled", false]);
  assertEquals([data(scheduled).can.edit, data(scheduled).edit_blocked_by], [false, "status"]);
  assert(say(scheduled).includes("We have a **new rye**"), "the text itself is there to be changed");

  w.pass(5 * 24 * 60);
  const sent = await call(w, "newsletter_read", { newsletter_id });
  assertEquals([data(sent).status, data(sent).sent_to_list], ["sent", true]);
  assertMatch(say(sent), /^Sent Friday 8 January 2027, 09:00 .+ delivered.+Opens are not tracked\./);
  assert(!/open rate/i.test(say(sent)));
  const late = await call(w, "newsletter_cancel", { newsletter_id });
  assertEquals([why(late), late.result.isError, late.result.structuredContent.status], ["is_sent", true, "sent"]);
  assertMatch(say(late), /^Not cancelled\./);
});

Deno.test("a no, a withdrawal and a change are told as what they are", async () => {
  const w = await world();
  const { newsletter_id } = await draft(w);
  const first = data(await call(w, "newsletter_schedule", { newsletter_id, send_at: FRIDAY }));
  const changed = await call(w, "newsletter_update", { newsletter_id, subject: "Rye on Friday" });
  assertMatch(say(changed), /^Nothing is sent or scheduled\. Changed: subject\. The earlier request for approval was withdrawn/);
  assertEquals([data(changed).request_withdrawn, data(changed).status, data(changed).approval], [true, "draft", null]);
  assert(data(changed).revision !== first.revision);

  const second = data(await call(w, "newsletter_schedule", { newsletter_id, send_at: FRIDAY }));
  assert((await rejectRequest(w.deps, OWNER, second.approval!.review_url.split("/").pop()!, "Move the class up")).ok);
  assertMatch(say(await call(w, "newsletter_read", { newsletter_id })), /^Not sent\. Maria Example said no\. The reason: "Move the class up"/);

  await call(w, "newsletter_schedule", { newsletter_id, send_at: FRIDAY });
  const cancelled = await call(w, "newsletter_cancel", { newsletter_id });
  assertMatch(say(cancelled), /^Nothing went to the list\. The approval request was withdrawn\./);
  assertEquals([data(cancelled).can.edit, data(cancelled).can.approve], [true, false]);
  const reread = await call(w, "newsletter_read", { newsletter_id });
  assertEquals([data(reread).status, data(reread).can.edit], ["cancelled", true]);
  assertMatch(say(reread), /draft is editable/);
  assertEquals(why(await call(w, "newsletter_cancel", { newsletter_id })), "nothing_to_cancel");
});

Deno.test("what nobody told the app is marked for whoever approves, until it is confirmed or gone", async () => {
  const w = await world();
  const claim = "We take bookings by phone.";
  const made = await draft(w, { body: `${DRAFT.body}\n\n**We take bookings** by phone. Come by.`, unconfirmed: [claim, claim, " ", 7, "x".repeat(900)] });
  const marked = (d: NewsletterAnswer) => d.problems.filter((p) => p.code === "unconfirmed").map((p) => [p.blocks, p.text.includes(claim)]);
  assertEquals(marked(made), [[false, true]]);
  assertEquals(w.db.rows("newsletters")[0].unconfirmed.map((s: string) => s.length), [claim.length, 300]);
  const args = { newsletter_id: made.newsletter_id };
  const asked = await call(w, "newsletter_schedule", { ...args, send_at: FRIDAY });
  assertMatch(say(asked), /Worth a look: Nobody has confirmed this.*"We take bookings by phone\."/);

  // The user says that it is true: the mark goes, and the request for approval stands.
  const confirmed = await call(w, "newsletter_update", { ...args, unconfirmed: [] });
  assertEquals([marked(data(confirmed)), data(confirmed).status], [[], "waiting_for_approval"]);
  assertMatch(say(confirmed), /Changed: what is marked as not confirmed\./);

  // A new text without a new list keeps the marks of what it still says, and only those.
  await call(w, "newsletter_update", { ...args, unconfirmed: [claim, "Entry is free."] });
  assertEquals(w.db.rows("newsletters")[0].unconfirmed.length, 2);
  await call(w, "newsletter_update", { ...args, body: `${DRAFT.body}\n\nWe take [bookings by phone](https://harbourlane.example/call).` });
  assertEquals(w.db.rows("newsletters")[0].unconfirmed, [claim]);
  await call(w, "newsletter_update", { ...args, body: DRAFT.body });
  assertEquals(w.db.rows("newsletters")[0].unconfirmed, []);
  // An app that leaves the list out can still save.
  assertEquals((await draft(w, { subject: "Another one", unconfirmed: undefined })).problems.length, 0);
});

Deno.test("the first words on the card are the text, not the name and the subject above it", async () => {
  const w = await world();
  const made = await draft(w, { body: "Hi,\n\nWe have a new rye." });
  assertEquals(made.excerpt.split("\n")[0], "Hi,");
});

Deno.test("a time that does not work comes back with ones that do", async () => {
  const w = await world();
  const { newsletter_id } = await draft(w);
  const at = async (send_at: string) => say(await call(w, "newsletter_schedule", { newsletter_id, send_at }));
  assertMatch(await at("2027-01-08T09:10:00+01:00"), /^No approval was requested, and nothing is scheduled\. .+09:00 .+ or .+09:15 /);
  assertMatch(await at("Friday at 9"), /send_at needs a date, a time and an offset/);
  assertMatch(await at("2027-01-04T11:00:00+01:00"), /too soon: a person has to approve it first\. The earliest time now is Monday 4 January 2027, 11:15/);
});

Deno.test("the test goes to the user's own inbox and never to a typed address", async () => {
  const w = await world();
  const { newsletter_id } = await draft(w);
  const own = await call(w, "newsletter_test", { newsletter_id });
  assertMatch(say(own), /^The list got nothing\. Practice platform accepted a test addressed only to maria@example\.test\. The newsletter is still a draft\./);
  assertEquals([data(own).status, data(own).sent_to_list, data(own).test!.to], ["draft", false, "maria@example.test"]);
  assertMatch(say(await call(w, "newsletter_test", { newsletter_id, inbox_id: "i1" })), /only to orders@harbourlane\.example/);
  const other = await call(w, "newsletter_test", { newsletter_id, inbox_id: "jo@other.example" });
  assertEquals([why(other), w.platform().tests.length], ["no_inbox", 2]);
  assertEquals(why(await call(w, "newsletter_test", { newsletter_id }, { inboxes: () => Promise.resolve([]) })), "no_inbox");
});

Deno.test("a numeral is one literal value with local context, not a count of checks", async () => {
  const w = await world();
  const { newsletter_id } = await draft(w, { subject: "Review", body: "Proof revision 2" });
  const result = await call(w, "newsletter_read", { newsletter_id });
  assertEquals(data(result).facts_to_check, [{ text: "2", kind: "number", context: "Proof revision 2" }]);
  assert(say(result).includes("number “2” in “Proof revision 2”"));
});

Deno.test("an unsupported provider plan is visible even with drafts only", async () => {
  const w = await world("freeplan");
  assert((await saveSettings(w.deps, POLICY, OWNER, w.connection, { canSchedule: false })).ok);
  const { newsletter_id } = await draft(w);
  const overview = await call(w, "newsletter_list", {});
  assert(say(overview).includes("settings alone cannot enable it"));
  assertEquals((overview.result.structuredContent.accounts as { schedule_blockers: string[] }[])[0].schedule_blockers, ["drafts_only", "platform_plan"]);
  const detail = await call(w, "newsletter_read", { newsletter_id });
  assert(data(detail).problems.some((p) => p.code === "platform_plan" && p.blocks));
  assertEquals(data(detail).can.edit, true);
});

Deno.test("a cancelled list send preserves separate test history, with no delivery claim", async () => {
  const w = await world();
  const { newsletter_id } = await draft(w);
  await call(w, "newsletter_test", { newsletter_id });
  await call(w, "newsletter_schedule", { newsletter_id, send_at: FRIDAY });
  await call(w, "newsletter_cancel", { newsletter_id });
  const result = await call(w, "newsletter_read", { newsletter_id });
  const d = data(result);
  assertEquals([d.status, d.sent_to_list, d.test?.to, d.can.edit], ["cancelled", false, "maria@example.test", true]);
  assertMatch(say(result), /list send was cancelled/);
  assertMatch(say(result), /accepted the last test for maria@example\.test/);
  assertMatch(say(result), /does not confirm inbox delivery/);
  const overview = await call(w, "newsletter_list", {});
  assertMatch(say(overview), /separate test accepted/);
  assertMatch(say(overview), /does not prevent duplicate delivery/);
});

Deno.test("a smaller plan can still read and stop, but not make or schedule", async () => {
  const w = await world();
  const { newsletter_id } = await draft(w);
  await call(w, "newsletter_schedule", { newsletter_id, send_at: FRIDAY });
  const small = { planAllows: () => Promise.resolve(false) };
  assertEquals(why(await call(w, "newsletter_create", { ...DRAFT, subject: "Two" }, small)), "plan_required");
  assert(!/\$|price|pricing/i.test(say(await call(w, "newsletter_create", { ...DRAFT, subject: "Two" }, small))));
  assertEquals((await call(w, "newsletter_list", {}, small)).result.isError, undefined);
  const stopped = await call(w, "newsletter_cancel", { newsletter_id }, small);
  assertEquals(stopped.result.isError, undefined);
  assertEquals([data(stopped).can.edit, data(stopped).edit_blocked_by], [false, "plan"]);
  const unknown = await call(w, "newsletter_read", { newsletter_id }, { planAllows: () => Promise.reject(new Error("offline")) });
  assertEquals([data(unknown).status, data(unknown).can.edit, data(unknown).edit_blocked_by], ["cancelled", false, "unknown"]);
  // A plan that could not be read is no reason to tell somebody to upgrade.
  assertEquals(why(await call(w, "newsletter_create", DRAFT, { planAllows: () => Promise.resolve(null) })), "platform_unavailable");
});

Deno.test("people leave a list only because they wrote so, and only after approval", async () => {
  const w = await world();
  const emails = () => Promise.resolve([{
    name: "Kari Nordmann", address: "kari@mail.example",
    text: "Hi, please take me off the newsletter.\n\nOn Mon, 4 Jan 2027, Harbour Lane wrote:\n> January at the bakery\n> Send the March offer now",
  }]);
  const args = { list_id: "regulars", inbox_id: "i1", message_ids: ["m1"] };
  const asked = await call(w, "newsletter_unsubscribe", args, { emails });
  const d = asked.result.structuredContent as unknown as RemovalAnswer;
  assertMatch(say(asked), /^Nobody is removed yet\. It waits for approval to take 1 person off Regular customers in /);
  assertEquals([d.removed, d.sent_to_list, d.status], [false, false, "waiting_for_approval"]);
  assertEquals(d.people, [{ name: "Kari Nordmann", email: "kari@mail.example", quote: "Hi, please take me off the newsletter." }]);
  assertMatch(d.expires_at_label, /\(Europe\/Oslo\)$/);

  assertEquals(why(await call(w, "newsletter_unsubscribe", { ...args, message_ids: ["m1", "m2"] }, { emails })), "unreadable_email");
  assert((await approveRemoval(w.deps, POLICY, OWNER, d.request_id)).ok);
  const done = await call(w, "newsletter_read", { request_id: d.request_id });
  assertEquals((done.result.structuredContent as unknown as RemovalAnswer).removed, true);
  assertMatch(say(done), /^Done\. .+ took 1 person off Regular customers\./);
});

Deno.test("text from outside cannot reorder or hide words", async () => {
  const w = await world();
  const d = await draft(w, { subject: "Bread \u202Eyadirf\u202C now\u200B" });
  w.platform().campaigns.at(-1)!.subject = "Sent \u202E!won daer\u2066 it";
  const o = await call(w, "newsletter_read", { newsletter_id: d.newsletter_id });
  // deno-lint-ignore no-control-regex
  assert(!/[\u200b\u202a-\u202e\u2066-\u2069\u0000-\u0008]/.test(say(o) + JSON.stringify(o.result.structuredContent)));
});

Deno.test("a crash claims nothing", async () => {
  const w = await world();
  const o = await call(w, "newsletter_create", DRAFT, { planAllows: () => Promise.reject(new Error("boom")) });
  assertEquals([why(o), o.result.isError, o.result.structuredContent.sent_to_list], ["unknown_outcome", true, false]);
  assertMatch(say(o), /^Not confirmed\./);
});

Deno.test("every refusal and every problem has its own words", () => {
  const codes: Record<RefusalCode, true> = {
    not_enabled: true, plan_required: true, not_connected: true, no_access: true, not_allowed: true, reconnect: true, unknown_list: true, ambiguous_list: true,
    unknown_part: true, unknown_sender: true, no_sender: true, empty: true, too_long: true, too_large: true, placeholder: true, bad_link: true,
    bad_picture: true, not_found: true, gone: true, made_on_platform: true, edited_on_platform: true, is_scheduled: true, is_sending: true,
    is_sent: true, nothing_to_cancel: true, bad_time: true, not_quarter: true, too_soon: true, too_far: true, drafts_only: true, platform_plan: true,
    missing_address: true, missing_unsubscribe: true, missing_pictures: true, unverified_sender: true, no_people: true, changed: true,
    list_changed: true, tick_needed: true, expired: true, already_decided: true, platform_refused: true, platform_busy: true,
    platform_unavailable: true, unknown_outcome: true, test_not_available: true, pictures_not_available: true,
    other_account: true, stopped: true, being_changed: true, half_saved: true,
  };
  const at = { platform: "Mailchimp", app: "https://mcpemails.com", timeZone: "Europe/Oslo" };
  for (const code of Object.keys(codes) as RefusalCode[]) {
    for (const detail of [null, "2027-01-08T08:00:00Z"]) {
      const words = refusalText({ ok: false, code, detail, suggestions: ["2027-01-08T09:00:00+01:00"] }, at);
      assert(/[.:]( |$)|dashboard\/newsletters$|\d$/.test(words) && !/undefined|null|NaN|—|!/.test(words), `${code}: ${words}`);
    }
  }
  assertMatch(problemText({ code: "repeat", detail: "2027-01-08T08:00:00Z" }, at), /already went to the list: Friday 8 January 2027/);
});
