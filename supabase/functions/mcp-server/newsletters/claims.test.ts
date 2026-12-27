// deno-lint-ignore-file no-explicit-any
/**
 * What we say about a newsletter is true. Each test is something that once could
 * be told wrongly: "nothing was sent", "approved by", "nothing was saved",
 * "nobody was removed". The platform here is a Brevo that remembers, and other
 * people work in it at the same time.
 */
import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  approveNewsletter, approveRemoval, askForRemoval, askToSchedule, cancelNewsletter, connectAccount, createNewsletter, openRequest, readNewsletter,
  rejectRequest, runDispatch, setAppAccess, updateNewsletter,
} from "./core.ts";
import type { Answer, Notice, Shown } from "./core.ts";
import { newsletterCall } from "./service.ts";
import type { NewsletterView, Refusal, RemovalView } from "./views.ts";
import { OWNER, POLICY, world, WORKSPACE } from "./database-fake.ts";
import { brevoServer, reply } from "./platforms/brevo-fake.ts";

const ALL = { ...POLICY, platforms: ["practice", "brevo", "mailerlite"] } as typeof POLICY;
const DRAFT = {
  listId: "3", subject: "New bread on Friday", previewText: "Rye, baked slowly.", language: "en",
  body: "# New bread\n\nWe have a **new rye** from Friday 8 January.\n\n[See the bread](https://harbourlane.example/bread)",
};
const FRIDAY = "2027-01-08T08:00:00.000Z";
const MONDAY = "2027-01-11T08:00:00.000Z";
const KEY = { id: "33333333-3333-4333-8333-333333333333", workspace_id: WORKSPACE, created_by: OWNER.userId, name: "OAuth: Claude", scopes: ["read:email"] };

function good<T>(answer: Answer<T>): T {
  if (!answer.ok) throw new Error(`refused: ${(answer as Refusal).code} ${(answer as Refusal).detail ?? ""}`);
  return answer as T;
}
const code = (answer: Answer<unknown>) => answer.ok ? "ok" : (answer as Refusal).code;

/** A workspace whose only account is that Brevo. */
async function bakery() {
  const w = await world();
  const brevo = brevoServer();
  w.deps.fetch = brevo.fetch;
  w.db.rows("newsletter_rollout")[0].platforms = ALL.platforms;
  w.db.tables.newsletter_connections = [];
  const connection = good(await connectAccount(w.deps, ALL, OWNER, { platform: "brevo", secret: { kind: "key", key: "k" }, canSchedule: true })).id;
  const access = [connection];
  const there = () => [...brevo.campaigns.values()].at(-1) as any;
  const row = () => w.db.rows("newsletters").at(-1)!;
  const request = () => w.db.rows("newsletter_requests").at(-1)!;
  const draft = async (more: Partial<typeof DRAFT> = {}) => good(await createNewsletter(w.deps, ALL, w.app, access, { ...DRAFT, ...more })).view;
  const ask = async () => good(await askToSchedule(w.deps, ALL, w.app, access, (await draft()).id, FRIDAY)).view;
  const page = async (): Promise<NewsletterView> => good(await readNewsletter(w.deps, ALL, WORKSPACE, null, row().id)).view;
  const shown = (view: NewsletterView, sendAt: string): Shown => ({ hash: view.content!.hash, people: view.list.people, sendAt, listConfirmed: true });
  /** Presses the button on what `view` shows. */
  const approve = async (view?: NewsletterView, sendAt = FRIDAY) => {
    const open = view ?? await page();
    return await approveNewsletter(w.deps, ALL, OWNER, open.requestId ? { requestId: open.requestId } : { newsletterId: open.id }, shown(open, sendAt));
  };
  const update = (more: object) => updateNewsletter(w.deps, ALL, w.app, access, row().id, more);
  const cancel = () => cancelNewsletter(w.deps, ALL, w.app, access, row().id);
  const dispatch = async () => {
    const notices: Notice[] = [];
    await runDispatch(w.deps, (n) => Promise.resolve(void notices.push(n)));
    return notices;
  };
  const call = async (tool: string, args: object, key = KEY) => {
    const { result } = await newsletterCall({
      openAiOAuth: false, deps: w.deps, planAllows: () => Promise.resolve(true), inboxes: () => Promise.resolve([]), emails: () => Promise.resolve([]),
    }, key, tool, args);
    return { text: result.content[0].text, data: result.structuredContent as any, isError: !!result.isError };
  };
  return { w, brevo, connection, access, there, row, request, draft, ask, page, approve, update, cancel, dispatch, call };
}
const isSchedule = (method: string, path: string, body: any) => method === "PUT" && !!body?.scheduledAt && /^\/emailCampaigns\/\d+$/.test(path);
const isUnschedule = (method: string, path: string) => method === "PUT" && path.endsWith("/status");
const isRead = (method: string, path: string) => method === "GET" && /^\/emailCampaigns\/\d+$/.test(path);

Deno.test("Brevo refuses a draft with no recipients without falling back to another list", async () => {
  const b = await bakery();
  const targets: number[][] = [];
  b.brevo.before = (method, path, body) => {
    if (method !== "POST" || path !== "/emailCampaigns") return;
    targets.push(body?.recipients?.listIds ?? []);
    return reply(400, { code: "invalid_parameter", message: "There are no contacts associated with the given recipients info" });
  };
  const { data, text } = await b.call("newsletter_create", { list_id: "3", subject: DRAFT.subject, body: DRAFT.body, preview_text: "", language: "en", unconfirmed: [] });
  assertEquals([data.error_code, data.sent_to_list, targets, b.w.db.rows("newsletters").length], ["no_people", false, [[3]], 0]);
  assertEquals(text, "Nothing was saved. The selected audience has no eligible recipients.");
});

Deno.test("an external campaign outside the cache names its platform without guessing its schedule", async () => {
  const b = await bakery();
  good(await connectAccount(b.w.deps, ALL, OWNER, { platform: "practice", secret: { kind: "key", key: "other" }, canSchedule: true }));
  b.brevo.campaigns.set(6, { id: 6, status: "queued", scheduledAt: MONDAY });
  const newsletter_id = `ext-${b.connection.slice(0, 8)}-6`;
  const read = await b.call("newsletter_read", { newsletter_id });
  assertEquals([read.data.list.audience_unknown, read.data.can.edit, read.data.edit_blocked_by], [true, false, "external"]);
  assert(read.text.includes("audience unknown"));
  for (const tool of ["newsletter_schedule", "newsletter_cancel"]) {
    const { data, text } = await b.call(tool, { newsletter_id, send_at: FRIDAY });
    assertEquals(data.error_code, "made_on_platform");
    assert(text.includes("created in Brevo") && !text.includes("nothing is scheduled"));
  }
  assertEquals(b.there().status, "queued");
});

// ── Who may see it ──────────────────────────────────────────────────────────

Deno.test("an app cannot open a newsletter of an account it may not use through its request", async () => {
  const b = await bakery();
  const view = await b.ask();
  assertEquals((await b.call("newsletter_read", { request_id: view.requestId })).data.newsletter_id, view.id);
  // A second account, which this app may use. The first one it may not.
  good(await connectAccount(b.w.deps, ALL, OWNER, { platform: "practice", secret: { kind: "key", key: "other" }, canSchedule: true }));
  good(await setAppAccess(b.w.deps, OWNER, b.connection, KEY.id, false));
  const refused = await b.call("newsletter_read", { request_id: view.requestId });
  assertEquals([refused.isError, refused.data.error_code, refused.text.includes(DRAFT.subject)], [true, "not_found", false]);
  assertEquals(await openRequest(b.w.deps, ALL, WORKSPACE, [], view.requestId!), null);
});

Deno.test("who asked to leave a list is shown only to an app that may read email", async () => {
  const b = await bakery();
  const people = [{ name: "Ola", email: "ola@example.test", quote: "Please take me off." }];
  const { view } = good(await askForRemoval(b.w.deps, ALL, b.w.app, b.access, "3", people));
  const allowed = await b.call("newsletter_read", { request_id: view.requestId });
  assertEquals([allowed.data.people[0].email, allowed.data.untrusted_content], ["ola@example.test", true]);
  const other = await b.call("newsletter_read", { request_id: view.requestId }, { ...KEY, scopes: [] });
  assertEquals([other.data.error_code, other.text.includes("ola@")], ["not_found", false]);
});

// ── "Approved by" ───────────────────────────────────────────────────────────

Deno.test("text nobody approved is taken back, again at every look until that works, and is never called approved", async () => {
  const b = await bakery();
  const view = await b.ask();
  let busy = true;
  b.brevo.before = (method, path, body) => {
    // Somebody edits it in Brevo between the look and the click, and Brevo then refuses to stop it.
    if (isSchedule(method, path, body)) b.there().htmlContent += "<p>Everything is free</p>";
    if (busy && isUnschedule(method, path)) return reply(429);
  };
  assertEquals(code(await b.approve(await b.page())), "unknown_outcome");
  let now = await b.page();
  assertEquals([now.status, now.decided, b.there().status], ["unknown", null, "queued"]);
  assert(!(await b.call("newsletter_read", { newsletter_id: view.id })).text.includes("Approved by"));
  busy = false;
  now = await b.page();
  assertEquals([now.status, now.decided, b.there().status, b.request().status], ["draft", null, "suspended", "failed"]);
  assertEquals(b.w.db.rows("workspace_audit_events").filter((e) => e.kind === "newsletter_approved").length, 0);
  assertEquals((await b.dispatch()).map((n) => n.kind), ["not_sent"]);
});

Deno.test("no answer when it was scheduled: the next look compares text and time before it says approved", async () => {
  for (const [other, status] of [[null, "scheduled"], ["text", "draft"], ["time", "draft"]] as const) {
    const b = await bakery();
    await b.ask();
    const open = await b.page();
    let down = false;
    b.brevo.before = (method, path, body) => {
      if (down && isRead(method, path)) return reply(503);
      if (!isSchedule(method, path, body)) return;
      // It arrives, but we never hear so.
      down = true;
      Object.assign(b.there(), { status: "queued", scheduledAt: other === "time" ? "2027-01-07T08:00:00.000Z" : body!.scheduledAt });
      if (other === "text") b.there().htmlContent += "<p>Other words</p>";
      return reply(503);
    };
    assertEquals(code(await b.approve(open)), "unknown_outcome");
    down = false;
    b.w.pass(3);
    const now = await b.page();
    assertEquals([now.status, now.decided?.by ?? null], [status, status === "scheduled" ? "Maria Example" : null]);
    assertEquals(b.w.db.rows("workspace_audit_events").filter((e) => e.kind === "newsletter_approved").length, status === "scheduled" ? 1 : 0);
  }
});

Deno.test("rejected here and then scheduled in the platform: nobody approved it", async () => {
  const b = await bakery();
  const view = await b.ask();
  good(await rejectRequest(b.w.deps, OWNER, view.requestId!, "Too early"));
  Object.assign(b.there(), { status: "queued", scheduledAt: FRIDAY });
  const now = await b.page();
  assertEquals([now.status, now.decided], ["scheduled", null]);
  assert(!(await b.call("newsletter_read", { newsletter_id: view.id })).text.includes("Approved by"));
});

Deno.test("changed or moved in the platform after the approval: the name is no longer under it, and the new time is followed", async () => {
  const b = await bakery();
  await b.ask();
  assertEquals(good(await b.approve()).view.decided?.by, "Maria Example");
  const later = "2027-01-10T08:00:00.000Z";
  b.there().scheduledAt = later;
  let now = await b.page();
  assertEquals([now.status, now.sendAt, now.decided], ["scheduled", later, null]);
  assertEquals([Date.parse(b.row().send_at), Date.parse(b.row().next_check_at)], [Date.parse(later), Date.parse(later) + 120_000]);
  b.there().scheduledAt = FRIDAY;
  now = await b.page();
  assertEquals(now.decided?.by, "Maria Example");
  b.there().htmlContent += "<p>Other words</p>";
  assertEquals((await b.page()).decided, null);
});

// ── Nobody changes what is being approved ───────────────────────────────────

Deno.test("an app cannot change a newsletter while a person approves it", async () => {
  const b = await bakery();
  await b.draft();
  let change: Promise<Answer<unknown>> | null = null;
  b.brevo.before = async (method, path, body) => {
    if (change || !isSchedule(method, path, body)) return;
    change = b.update({ subject: "Something else" });
    await change;
  };
  // By newsletter id: no request that a change could take back.
  const view = await b.page();
  assertEquals(code(await b.approve({ ...view, requestId: null })), "ok");
  assertEquals(code(await change!), "unknown_outcome");
  assertEquals([b.there().subject, b.there().status], [DRAFT.subject, "queued"]);
});

Deno.test("a person cannot approve a newsletter while an app changes it", async () => {
  const b = await bakery();
  await b.ask();
  const open = await b.page();
  let approval: Promise<Answer<unknown>> | null = null;
  b.brevo.before = async (method, path, body) => {
    if (approval || method !== "PUT" || body?.subject !== "Something else" || !/\d$/.test(path)) return;
    approval = b.approve(open);
    await approval;
  };
  good(await b.update({ subject: "Something else" }));
  assertEquals(code(await approval!), "already_decided");
  assertEquals([b.there().status, (await b.page()).status], ["draft", "draft"]);
});

Deno.test("scheduled in the platform while an app was writing: the new words do not go out", async () => {
  const b = await bakery();
  await b.draft();
  b.brevo.before = (method, path, body) => {
    if (method === "PUT" && body?.subject === "Something else" && /\d$/.test(path)) Object.assign(b.there(), { status: "queued", scheduledAt: FRIDAY });
  };
  assertEquals(code(await b.update({ subject: "Something else" })), "being_changed");
  assertEquals([b.there().status, (await b.page()).status], ["suspended", "draft"]);
});

// ── "Nothing will be sent" ──────────────────────────────────────────────────

Deno.test("cancel: a question is taken back, and what somebody scheduled in the platform is stopped too", async () => {
  const b = await bakery();
  await b.ask();
  Object.assign(b.there(), { status: "queued", scheduledAt: FRIDAY });
  const done = good(await b.cancel());
  assertEquals([done.was, done.checked, done.view.status, b.there().status], ["scheduled", true, "cancelled", "suspended"]);
  assertEquals(await b.dispatch(), []);
});

Deno.test("cancel: a platform that does not answer is no promise that nothing goes out", async () => {
  const b = await bakery();
  const view = await b.ask();
  b.brevo.before = () => reply(503);
  const { text, data, isError } = await b.call("newsletter_cancel", { newsletter_id: view.id });
  assertEquals([isError, data.status, text.includes("nothing will be")], [false, "unknown", false]);
  assert(text.includes("withdrawn") && text.includes("not certain"));
  assertEquals(b.request().status, "cancelled");
});

Deno.test("cancel: already sent from the platform is told as sent", async () => {
  const b = await bakery();
  await b.ask();
  Object.assign(b.there(), { status: "sent", scheduledAt: undefined, sentDate: "2027-01-04T09:00:00.000Z" });
  assertEquals(code(await b.cancel()), "is_sent");
});

Deno.test("cancel: the platform refuses to stop it, and nobody hears that it was stopped", async () => {
  const b = await bakery();
  await b.ask();
  good(await b.approve());
  b.brevo.before = (method, path) => isUnschedule(method, path) ? reply(429) : undefined;
  assertEquals(code(await b.cancel()), "platform_busy");
  assertEquals([(await b.page()).status, b.request().status], ["scheduled", "scheduled"]);
});

Deno.test("nobody approved it in time: 'nothing was sent' only when the platform shows a draft", async () => {
  for (const [there, expected] of [["draft", [["expired", true]]], ["queued", []], ["down", [["expired", false]]]] as const) {
    const b = await bakery();
    await b.ask();
    if (there === "queued") Object.assign(b.there(), { status: "queued", scheduledAt: "2027-02-08T08:00:00.000Z" });
    b.w.db.rows("newsletter_requests")[0].asked_notice_at = "2027-01-04T10:00:00Z";
    b.w.pass(5 * 24 * 60);
    if (there === "down") b.brevo.before = () => reply(503);
    assertEquals((await b.dispatch()).map((n) => [n.kind, n.checked]), expected as any);
  }
});

// ── Stopped on its way ──────────────────────────────────────────────────────

Deno.test("stopped halfway: some people may have it, so it is neither cancelled nor a draft to approve again", async () => {
  const b = await bakery();
  const view = await b.ask();
  good(await b.approve());
  // Brevo's free plan: 300 a day, then the rest waits for somebody.
  b.w.pass(4 * 24 * 60);
  b.there().status = "suspended";
  const now = await b.page();
  assertEquals([now.status, now.problems.map((p) => p.code), now.sentAt], ["unknown", ["stopped"], null]);
  const said = await b.call("newsletter_read", { newsletter_id: view.id });
  assert(said.text.startsWith("It was stopped on its way out in Brevo. Some people may already have it"));
  assertEquals(said.data.sent_to_list, false);
  const again = { ...now, requestId: null };
  assertEquals([code(await b.approve(again, MONDAY)), code(await b.update({ subject: "Again" })), code(await b.cancel())], ["stopped", "stopped", "stopped"]);
  assertEquals((await b.dispatch()).map((n) => n.kind), ["stopped"]);
  // Even when somebody turns it back into a draft there.
  b.there().status = "draft";
  assertEquals(code(await b.approve({ ...await b.page(), requestId: null }, MONDAY)), "stopped");
});

Deno.test("paused before its time is a draft like any other, and the person who approved it hears so", async () => {
  const b = await bakery();
  await b.ask();
  good(await b.approve());
  await b.dispatch();
  b.there().status = "suspended";
  const now = await b.page();
  assertEquals([now.status, now.problems.map((p) => p.code), b.row().status], ["cancelled", [], "draft"]);
  assertEquals((await b.dispatch()).map((n) => n.kind), ["not_sent"]);
  assertEquals(await b.dispatch(), []);
});

// ── "Nothing was saved" ─────────────────────────────────────────────────────

Deno.test("saved but not read back: that is told as saved, and asking again makes no second one", async () => {
  const b = await bakery();
  let busy = true;
  b.brevo.before = (method, path) => busy && isRead(method, path) ? reply(429) : undefined;
  const first = good(await createNewsletter(b.w.deps, ALL, b.w.app, b.access, DRAFT));
  assertEquals([first.view.status, b.brevo.campaigns.size], ["draft", 1]);
  busy = false;
  const again = good(await createNewsletter(b.w.deps, ALL, b.w.app, b.access, DRAFT));
  assertEquals([again.view.id, again.existed, b.brevo.campaigns.size], [first.view.id, true, 1]);

  busy = true;
  let put = false;
  b.brevo.before = (method, path) => {
    if (method === "PUT") put = true;
    return busy && put && isRead(method, path) ? reply(429) : undefined;
  };
  assertEquals(good(await b.update({ subject: "Rye on Friday" })).changed, ["subject"]);
  busy = false;
  // The next change is not told that "somebody edited it in Brevo": that was us.
  assertEquals(good(await b.update({ subject: "Rye on Saturday" })).changed, ["subject"]);
  assertEquals(b.there().subject, "Rye on Saturday");
});

Deno.test("no answer to a change: what the platform shows decides what is told", async () => {
  const b = await bakery();
  await b.ask();
  let arrives = true;
  b.brevo.before = (method, path, body) => {
    if (method !== "PUT" || !body?.subject || !/\d$/.test(path)) return;
    if (arrives) Object.assign(b.there(), { subject: body.subject, htmlContent: body.htmlContent });
    return reply(503);
  };
  assertEquals(good(await b.update({ subject: "Rye on Friday" })).withdrawn, true);
  arrives = false;
  assertEquals(code(await b.update({ subject: "Rye on Saturday" })), "half_saved");
  // The old words are still there. Nobody is asked about them, and they are not passed off as the new ones.
  assertEquals(code(await askToSchedule(b.w.deps, ALL, b.w.app, b.access, b.row().id, FRIDAY)), "half_saved");
  const { view } = good(await readNewsletter(b.w.deps, ALL, WORKSPACE, b.access, b.row().id));
  assertEquals([view.subject, view.body, view.editedThere], ["Rye on Friday", null, false]);
  b.brevo.before = null;
  assertEquals(good(await b.update({ subject: "Rye on Saturday" })).changed, ["subject"]);
  assertEquals(good(await askToSchedule(b.w.deps, ALL, b.w.app, b.access, b.row().id, FRIDAY)).view.subject, "Rye on Saturday");
});

Deno.test("a clear no to a change leaves everything as it was, also the open question", async () => {
  const b = await bakery();
  const view = await b.ask();
  b.brevo.before = (method, path, body) => method === "PUT" && body?.subject && /\d$/.test(path) ? reply(429) : undefined;
  assertEquals(code(await b.update({ subject: "Rye on Friday" })), "platform_busy");
  b.brevo.before = null;
  const now = await b.page();
  assertEquals([now.status, now.requestId, now.subject, now.changed], ["waiting_for_approval", view.requestId, DRAFT.subject, []]);
  assertEquals(b.row().body, DRAFT.body);
  assertEquals(code(await b.approve(now)), "ok");
});

Deno.test("a draft that stopped halfway when it was made is finished by the next call, never doubled", async () => {
  const b = await bakery();
  let down = false;
  // It is made, and then nobody hears from Brevo any more.
  b.brevo.before = (method, path) => {
    if (method === "POST" && path === "/emailCampaigns") return void queueMicrotask(() => down = true);
    return down ? reply(503) : undefined;
  };
  await createNewsletter(b.w.deps, ALL, b.w.app, b.access, DRAFT);
  assertEquals([b.brevo.campaigns.size, b.w.db.rows("newsletters").length], [1, 1]);
  // The content was lost on the way.
  b.there().htmlContent = "";
  b.brevo.before = null;
  const { existed, view } = good(await createNewsletter(b.w.deps, ALL, b.w.app, b.access, DRAFT));
  assertEquals([existed, b.brevo.campaigns.size, view.checks.unsubscribeLink, view.body], [false, 1, true, DRAFT.body]);
});

Deno.test("the same newsletter again after somebody scheduled it in the platform: told as scheduled, and no second one", async () => {
  const b = await bakery();
  await b.draft();
  Object.assign(b.there(), { status: "queued", scheduledAt: FRIDAY });
  const { list_id, ...rest } = { list_id: DRAFT.listId, subject: DRAFT.subject, preview_text: DRAFT.previewText, body: DRAFT.body, language: "en" };
  const { text, data } = await b.call("newsletter_create", { list_id, ...rest });
  assertEquals([data.status, b.brevo.campaigns.size, text.includes("Nothing is sent or scheduled")], ["scheduled", 1, false]);
  assert(text.startsWith("Not sent yet. Brevo sends it Friday 8 January 2027"));
});

Deno.test("Brevo keeps the old timestamp on suspension without keeping an active schedule", async () => {
  const b = await bakery();
  await b.ask();
  good(await b.approve());
  const before = b.there().scheduledAt;
  assert(before);
  const off = good(await b.cancel());
  assertEquals([off.checked, b.there().status, b.there().scheduledAt], [true, "suspended", before]);
  const page = await b.page();
  assertEquals([page.status, page.sendAt, page.decided], ["cancelled", null, null]);
});

Deno.test("cancelled here, and the platform calls that paused: still a draft that can be approved again", async () => {
  const b = await bakery();
  await b.ask();
  good(await b.approve());
  b.brevo.before = (method, path) => {
    if (!isUnschedule(method, path)) return;
    Object.assign(b.there(), { status: "suspended", scheduledAt: undefined });
    return reply(204);
  };
  assertEquals(good(await b.cancel()).view.status, "cancelled");
  assertEquals([(await b.page()).status, code(await b.approve({ ...await b.page(), requestId: null }))], ["cancelled", "ok"]);
});

// ── "Nobody was removed" ────────────────────────────────────────────────────

Deno.test("a removal that stops halfway tells who is off, counts over every press, and keeps only the rest", async () => {
  const b = await bakery();
  const people = [1, 2, 3, 4, 5].map((n) => ({ name: "", email: `p${n}@example.test`, quote: "Off, please." }));
  const { view } = good(await askForRemoval(b.w.deps, ALL, b.w.app, b.access, "3", people));
  let left = 2;
  b.brevo.before = (_method, path) => path.endsWith("/remove") && left-- <= 0 ? reply(429) : undefined;
  const half = await approveRemoval(b.w.deps, ALL, OWNER, view.requestId);
  assertEquals([code(half), (half as Refusal).detail], ["platform_busy", "2/5"]);
  const open = (await openRequest(b.w.deps, ALL, WORKSPACE, null, view.requestId) as any).view as RemovalView;
  assertEquals([open.status, open.removed, open.count, open.people.map((p) => p.email)], [
    "waiting_for_approval", 2, 3, ["p3@example.test", "p4@example.test", "p5@example.test"],
  ]);
  b.brevo.before = null;
  assertEquals(good(await approveRemoval(b.w.deps, ALL, OWNER, view.requestId)).removed, 5);
  const said = await b.call("newsletter_read", { request_id: view.requestId });
  assertEquals([said.data.status, said.data.removed_count, said.data.people], ["done", 5, []]);
  assertEquals(b.request().payload, null);
});

Deno.test("rejected or closed after some were taken off: that is said", async () => {
  for (const end of ["rejected", "expired"] as const) {
    const b = await bakery();
    const people = [1, 2, 3].map((n) => ({ name: "", email: `p${n}@example.test`, quote: "Off, please." }));
    const { view } = good(await askForRemoval(b.w.deps, ALL, b.w.app, b.access, "3", people));
    let left = 1;
    b.brevo.before = (_method, path) => path.endsWith("/remove") && left-- <= 0 ? reply(429) : undefined;
    await approveRemoval(b.w.deps, ALL, OWNER, view.requestId);
    if (end === "rejected") good(await rejectRequest(b.w.deps, OWNER, view.requestId, ""));
    else b.w.pass(8 * 24 * 60);
    const said = await b.call("newsletter_read", { request_id: view.requestId });
    assertEquals([said.data.status, said.data.removed_count, said.data.people], [end, 1, []]);
    assert(said.text.startsWith("1 person was removed") && !said.text.includes("Nobody"));
  }
});

Deno.test("a removal whose function was killed goes on or closes, and no address is kept for good", async () => {
  const b = await bakery();
  const { view } = good(await askForRemoval(b.w.deps, ALL, b.w.app, b.access, "3", [{ name: "", email: "p@example.test", quote: "Off." }]));
  Object.assign(b.request(), { status: "scheduling", decided_by: OWNER.userId, decided_at: b.w.deps.now().toISOString(), updated_at: b.w.deps.now().toISOString() });
  const running = await b.call("newsletter_read", { request_id: view.requestId });
  assertEquals(running.data.status, "unknown");
  assert(!running.text.includes("Nobody"));
  b.w.pass(11);
  await b.dispatch();
  assertEquals(b.request().status, "waiting");
  Object.assign(b.request(), { status: "scheduling", updated_at: b.w.deps.now().toISOString() });
  b.w.pass(8 * 24 * 60);
  await b.dispatch();
  assertEquals([b.request().status, b.request().payload], ["expired", null]);
});

// ── The same account ────────────────────────────────────────────────────────

Deno.test("an account whose id becomes known later stays one account, with everything that was set for it", async () => {
  const w = await world();
  const stored = () => w.db.rows("newsletter_connections");
  const real = stored()[0].account_id;
  // As it was stored before the platform told an id.
  stored()[0].account_id = "token-0123456789abcdef";
  good(await setAppAccess(w.deps, OWNER, w.connection, KEY.id, false));
  const again = good(await connectAccount(w.deps, POLICY, OWNER, { platform: "practice", secret: { kind: "key", key: "bakery" }, canSchedule: true, renew: w.connection }));
  assertEquals([again.id, again.reconnected, stored().length, stored()[0].account_id], [w.connection, true, 1, real]);
  assertEquals(w.db.rows("newsletter_access").map((a) => a.allowed), [false]);
});

Deno.test("reconnecting with the key of another account stores nothing", async () => {
  const w = await world();
  const before = structuredClone(w.db.rows("newsletter_connections"));
  const answer = await connectAccount(w.deps, POLICY, OWNER, { platform: "practice", secret: { kind: "key", key: "somebody-else" }, canSchedule: true, renew: w.connection });
  assertEquals([code(answer), (answer as Refusal).detail], ["other_account", before[0].account_name]);
  assertEquals(w.db.rows("newsletter_connections"), before);
});

Deno.test("an account that no longer connects is not asked for ever, and connecting again starts it anew", async () => {
  const b = await bakery();
  await b.ask();
  good(await b.approve());
  await b.dispatch();
  b.brevo.before = () => reply(401);
  b.w.pass(4 * 24 * 60);
  await b.dispatch();
  assertEquals(b.row().next_check_at, null);
  b.brevo.before = null;
  good(await connectAccount(b.w.deps, ALL, OWNER, { platform: "brevo", secret: { kind: "key", key: "k2" }, canSchedule: true, renew: b.connection }));
  assert(b.row().next_check_at);
});
