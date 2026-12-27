import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  accountsForApp, appHasAccount, approveNewsletter, approveRemoval, askForRemoval, askToSchedule, cancelNewsletter, connectAccount, createNewsletter,
  disconnectAccount, listConnections, listNewsletters, openRequest, readNewsletter, rejectRequest, runDispatch, saveSettings,
  setAppAccess, testNewsletter, updateNewsletter,
} from "./core.ts";
import type { Answer, Notice, Shown } from "./core.ts";
import { practiceAllowed } from "./rollout.ts";
import { PlatformError } from "./contract.ts";
import type { NewsletterView, Refusal } from "./views.ts";
import { OWNER, POLICY, world, WORKSPACE } from "./database-fake.ts";

type World = Awaited<ReturnType<typeof world>>;

const DRAFT = {
  listId: "regulars", subject: "New bread on Friday", previewText: "Rye, baked slowly.", language: "en",
  body: "# New bread\n\nWe have a **new rye** from Friday 8 January.\n\n[See the bread](https://harbourlane.example/bread)",
};
const FRIDAY = "2027-01-08T09:00:00+01:00";

function good<T>(answer: Answer<T>): T {
  if (!answer.ok) throw new Error(`refused: ${(answer as Refusal).code} ${(answer as Refusal).detail ?? ""}`);
  return answer as T;
}
const code = (answer: Answer<unknown>) => answer.ok ? "ok" : (answer as Refusal).code;

async function drafted(w: World, change: Partial<typeof DRAFT> = {}) {
  return good(await createNewsletter(w.deps, POLICY, w.app, w.access, { ...DRAFT, ...change })).view;
}
async function asked(w: World, sendAt = FRIDAY) {
  const draft = await drafted(w);
  return good(await askToSchedule(w.deps, POLICY, w.app, w.access, draft.id, sendAt)).view;
}
/** What the approval page would send back for this view. */
const seen = (view: NewsletterView, more: Partial<Shown> = {}): Shown =>
  ({ hash: view.content!.hash, people: view.list.people, sendAt: view.sendAt!, listConfirmed: true, ...more });
async function page(w: World, requestId: string): Promise<NewsletterView> {
  const open = await openRequest(w.deps, POLICY, WORKSPACE, null, requestId);
  if (!open || !("kind" in open) || open.kind !== "send") throw new Error("not a newsletter request");
  return open.view;
}
const scheduledAt = (w: World) => w.platform().campaigns.at(-1)!.sendAt as string | null;

Deno.test("a draft is saved on the platform, for the list that was named, and nothing is scheduled", async () => {
  const w = await world();
  const { view, existed } = good(await createNewsletter(w.deps, POLICY, w.app, w.access, DRAFT));
  assertEquals([view.status, view.list.name, view.list.people, existed], ["draft", "Regular customers", 1842, false]);
  assertEquals(view.from.email, "hello@harbourlane.example");
  assert(view.content!.html.includes("12 Harbour Lane"));
  assertEquals(view.checks, { unsubscribeLink: true, postalAddress: true, verifiedSender: true });
  assertEquals(view.problems, []);
  assertEquals(view.tickNeeded, true);
  assertEquals(scheduledAt(w), null);

  // The app never got our answer and asks again: one newsletter, not two.
  const again = good(await createNewsletter(w.deps, POLICY, w.app, w.access, DRAFT));
  assertEquals([again.view.id, again.existed], [view.id, true]);
  assertEquals(w.platform().campaigns.length, 5);
});

Deno.test("a tag or segment is used only as named, never widened to the whole list", async () => {
  const w = await world();
  const { view } = good(await createNewsletter(w.deps, POLICY, w.app, w.access, { ...DRAFT, partId: "lunch" }));
  assertEquals([view.list.partName, view.list.people], ["Lunch club", 214]);
  assertEquals(code(await createNewsletter(w.deps, POLICY, w.app, w.access, { ...DRAFT, partId: "gone" })), "unknown_part");
  assertEquals(code(await createNewsletter(w.deps, POLICY, w.app, w.access, { ...DRAFT, listId: "nobody" })), "unknown_list");
  assertEquals(code(await createNewsletter(w.deps, POLICY, w.app, w.access, { ...DRAFT, from: "boss@elsewhere.example" })), "unknown_sender");
  assertEquals(code(await createNewsletter(w.deps, POLICY, w.app, w.access, { ...DRAFT, body: "Costs [price] now." })), "placeholder");
  // Moving to another list leaves the old list's tag behind.
  const moved = good(await updateNewsletter(w.deps, POLICY, w.app, w.access, view.id, { listId: "classes" }));
  assertEquals([moved.view.list.name, moved.view.list.partName, moved.changed], ["Class sign-ups", null, ["list"]]);
});

Deno.test("asking schedules nothing; approving does, and only the platform's confirmation counts", async () => {
  const w = await world();
  const view = await asked(w);
  assertEquals([view.status, scheduledAt(w)], ["waiting_for_approval", null]);
  assertEquals(view.decideBy, "2027-01-08T07:50:00.000Z");
  const again = good(await askToSchedule(w.deps, POLICY, w.app, w.access, view.id, FRIDAY));
  assertEquals([again.again, again.view.requestId], [true, view.requestId]);

  const open = await page(w, view.requestId!);
  assertEquals(code(await approveNewsletter(w.deps, POLICY, OWNER, { requestId: view.requestId! }, seen(open, { listConfirmed: false }))), "tick_needed");
  assertEquals(code(await approveNewsletter(w.deps, POLICY, { ...OWNER, role: "member" }, { requestId: view.requestId! }, seen(open))), "not_allowed");
  assertEquals(scheduledAt(w), null);
  const done = good(await approveNewsletter(w.deps, POLICY, OWNER, { requestId: view.requestId! }, seen(open)));
  assertEquals([done.view.status, scheduledAt(w)], ["scheduled", "2027-01-08T08:00:00.000Z"]);
  assertEquals(done.view.decided!.by, "Maria Example");
  // A second press, or a second person.
  assertEquals(code(await approveNewsletter(w.deps, POLICY, OWNER, { requestId: view.requestId! }, seen(open))), "already_decided");
  // The tick is asked once per list.
  assertEquals((await drafted(w, { subject: "Another one" })).tickNeeded, false);
  assertEquals(w.db.rows("workspace_audit_events").map((e) => e.kind), ["newsletter_connected", "newsletter_list_confirmed", "newsletter_approved"]);
});

Deno.test("text or list changed on the platform after the page was opened: nothing is scheduled", async () => {
  const w = await world();
  const view = await asked(w);
  const open = await page(w, view.requestId!);
  w.platform().campaigns.at(-1)!.html += "<p>One more line</p>";
  assertEquals(code(await approveNewsletter(w.deps, POLICY, OWNER, { requestId: view.requestId! }, seen(open))), "changed");
  assertEquals(scheduledAt(w), null);
  const after = await page(w, view.requestId!);
  assertEquals(after.changed, ["text"]);
  // An app may not write over what a person changed there, unless it was told to.
  assertEquals(code(await updateNewsletter(w.deps, POLICY, w.app, w.access, view.id, { subject: "Mine again" })), "edited_on_platform");
  // Once the page shows the new text, it can be approved.
  assertEquals(good(await approveNewsletter(w.deps, POLICY, OWNER, { requestId: view.requestId! }, seen(after))).view.status, "scheduled");
});

Deno.test("changed at the very moment it is scheduled: taken back, and never called unscheduled when that fails", async () => {
  for (const stuck of [false, true]) {
    const w = await world();
    const view = await asked(w);
    const open = await page(w, view.requestId!);
    const from = w.db.from.bind(w.db);
    w.db.from = (table: string) => {
      const c = table === "newsletter_practice" ? w.platform().campaigns.at(-1)! : null;
      if (c?.sendAt && !c.html.includes("Later")) c.html += "<p>Later</p>";
      return from(table);
    };
    w.db.beforeWrite = (table) => {
      if (stuck && table === "newsletter_practice" && scheduledAt(w)) throw new PlatformError("practice", "busy");
    };
    const answer = await approveNewsletter(w.deps, POLICY, OWNER, { requestId: view.requestId! }, seen(open));
    assertEquals([code(answer), !!scheduledAt(w)], stuck ? ["unknown_outcome", true] : ["changed", false]);
    assertEquals(w.db.rows("newsletter_requests").at(-1)!.status, stuck ? "unknown" : "waiting");
  }
});

Deno.test("a list that grew by a lot is shown again", async () => {
  const w = await world();
  const view = await asked(w);
  const open = await page(w, view.requestId!);
  const answer = await approveNewsletter(w.deps, POLICY, OWNER, { requestId: view.requestId! }, seen(open, { people: 1200 }));
  assertEquals([code(answer), (answer as Refusal).people], ["list_changed", { shown: 1200, now: 1842 }]);
  assertEquals(scheduledAt(w), null);
});

Deno.test("a late approval sends nothing, and the expired draft can be asked for again", async () => {
  const w = await world();
  const view = await asked(w, "2027-01-04T12:00:00+01:00");
  const open = await page(w, view.requestId!);
  w.pass(51);
  assertEquals(code(await approveNewsletter(w.deps, POLICY, OWNER, { requestId: view.requestId! }, seen(open))), "expired");
  assertEquals(scheduledAt(w), null);
  assertEquals((await page(w, view.requestId!)).status, "expired");
  const notices: Notice[] = [];
  await runDispatch(w.deps, (n) => Promise.resolve(void notices.push(n)));
  assertEquals(notices.map((n) => n.kind), ["expired"]);
  assertEquals((await page(w, view.requestId!)).status, "expired");
  // The owner picks a new time on the same page.
  const picked = good(await approveNewsletter(w.deps, POLICY, OWNER, { newsletterId: view.id }, seen(await page(w, view.requestId!), { sendAt: FRIDAY })));
  assertEquals([picked.view.status, scheduledAt(w)], ["scheduled", "2027-01-08T08:00:00.000Z"]);
});

Deno.test("two people press at the same moment: one schedules, the other is told it was decided", async () => {
  const w = await world();
  const view = await asked(w);
  const open = await page(w, view.requestId!);
  const answers = await Promise.all([1, 2].map(() => approveNewsletter(w.deps, POLICY, OWNER, { requestId: view.requestId! }, seen(open))));
  assertEquals(answers.map(code).sort(), ["already_decided", "ok"]);
  assertEquals(w.db.rows("newsletter_requests").length, 1);
});

Deno.test("no clear answer from the platform: it is looked up, never guessed", async () => {
  // It did schedule: reading it back settles it.
  const lucky = await world("unclear");
  const one = await asked(lucky);
  const open = await page(lucky, one.requestId!);
  assertEquals(good(await approveNewsletter(lucky.deps, POLICY, OWNER, { requestId: one.requestId! }, seen(open))).view.status, "scheduled");
  // It did not, but a call without an answer can still arrive. Two minutes later that is certain, and the person is told.
  const silent = await world("silent");
  const two = await asked(silent);
  const shown = seen(await page(silent, two.requestId!));
  assertEquals(code(await approveNewsletter(silent.deps, POLICY, OWNER, { requestId: two.requestId! }, shown)), "unknown_outcome");
  assertEquals((await page(silent, two.requestId!)).status, "unknown");
  silent.pass(3);
  const told: Notice[] = [];
  for (let i = 0; i < 2; i++) await runDispatch(silent.deps, (n) => Promise.resolve(void told.push(n)));
  assertEquals(told.map((n) => n.kind), ["not_sent"]);
  assertEquals([(await page(silent, two.requestId!)).status, scheduledAt(silent)], ["draft", null]);
  // Too busy: nothing happened, and that is what the page says.
  const busy = await world("busy");
  const three = await asked(busy);
  assertEquals(code(await approveNewsletter(busy.deps, POLICY, OWNER, { requestId: three.requestId! }, seen(await page(busy, three.requestId!)))), "platform_busy");
  assertEquals([(await page(busy, three.requestId!)).status, scheduledAt(busy)], ["waiting_for_approval", null]);
});

Deno.test("an app may change a waiting draft: the question is taken back first", async () => {
  const w = await world();
  const view = await asked(w);
  const changed = good(await updateNewsletter(w.deps, POLICY, w.app, w.access, view.id, { subject: "Rye on Friday" }));
  assertEquals([changed.withdrawn, changed.view.status, changed.changed], [true, "draft", ["subject"]]);
  assertEquals(code(await approveNewsletter(w.deps, POLICY, OWNER, { requestId: view.requestId! }, seen(view))), "already_decided");
  assertEquals(scheduledAt(w), null);
  // Asking again makes a new question with a new link.
  const again = good(await askToSchedule(w.deps, POLICY, w.app, w.access, view.id, FRIDAY));
  assert(again.view.requestId !== view.requestId);
  const same = good(await updateNewsletter(w.deps, POLICY, w.app, w.access, view.id, { subject: "Rye on Friday" }));
  assertEquals([same.changed, same.withdrawn], [[], false]);
});

Deno.test("cancel: a question is taken back, a scheduled one becomes a draft, a sent one stays sent", async () => {
  const w = await world();
  const view = await asked(w);
  assertEquals(good(await cancelNewsletter(w.deps, POLICY, w.app, w.access, view.id)).was, "waiting_for_approval");
  assertEquals((await page(w, view.requestId!)).status, "cancelled");
  assertEquals(code(await cancelNewsletter(w.deps, POLICY, w.app, w.access, view.id)), "nothing_to_cancel");

  const next = good(await askToSchedule(w.deps, POLICY, w.app, w.access, view.id, FRIDAY)).view;
  good(await approveNewsletter(w.deps, POLICY, OWNER, { requestId: next.requestId! }, seen(await page(w, next.requestId!))));
  assertEquals(code(await updateNewsletter(w.deps, POLICY, w.app, w.access, view.id, { subject: "Too late" })), "is_scheduled");
  const off = good(await cancelNewsletter(w.deps, POLICY, w.app, w.access, view.id));
  assertEquals([off.was, off.view.status, scheduledAt(w)], ["scheduled", "cancelled", null]);

  const last = good(await askToSchedule(w.deps, POLICY, w.app, w.access, view.id, FRIDAY)).view;
  good(await approveNewsletter(w.deps, POLICY, OWNER, { requestId: last.requestId! }, seen(await page(w, last.requestId!))));
  w.pass(4 * 24 * 60);
  assertEquals(code(await cancelNewsletter(w.deps, POLICY, w.app, w.access, view.id)), "is_sent");
});

Deno.test("after it was sent, results come as totals", async () => {
  const w = await world();
  const view = await asked(w);
  good(await approveNewsletter(w.deps, POLICY, OWNER, { requestId: view.requestId! }, seen(await page(w, view.requestId!))));
  w.pass(4 * 24 * 60 - 60 + 5);
  const result = await runDispatch(w.deps, () => Promise.resolve());
  assertEquals([result.checked, result.failed], [1, 0]);
  const sent = good(await readNewsletter(w.deps, POLICY, WORKSPACE, w.access, view.id)).view;
  assertEquals([sent.status, sent.totals!.recipients], ["sent", 1842]);
  assert(!("opened" in sent.totals!));
});

Deno.test("scheduled or changed by hand in the platform: our rows follow", async () => {
  const w = await world();
  const view = await asked(w);
  w.platform().campaigns.at(-1)!.sendAt = "2027-01-09T08:00:00.000Z";
  const now = good(await readNewsletter(w.deps, POLICY, WORKSPACE, w.access, view.id)).view;
  assertEquals([now.status, now.sendAt], ["scheduled", "2027-01-09T08:00:00.000Z"]);
  assertEquals(w.db.rows("newsletter_requests")[0].status, "withdrawn");
  w.platform().campaigns.pop();
  assertEquals(good(await readNewsletter(w.deps, POLICY, WORKSPACE, w.access, view.id)).view.status, "gone");
});

Deno.test("recipients that are not one list or one part cannot be approved", async () => {
  const w = await world("twolists");
  // The app is told at once that the platform does not show the list it chose.
  const answer = await createNewsletter(w.deps, POLICY, w.app, w.access, DRAFT);
  assertEquals([code(answer), (answer as Refusal).detail], ["half_saved", "audience"]);
  const { view } = good(await readNewsletter(w.deps, POLICY, WORKSPACE, w.access, w.db.rows("newsletters")[0].id));
  assert(view.problems.some((p) => p.code === "list_unclear" && p.blocks));
  assertEquals(code(await askToSchedule(w.deps, POLICY, w.app, w.access, view.id, FRIDAY)), "changed");
});

Deno.test("drafts only: by the customer's choice, by the plan, or by our switch", async () => {
  const w = await world();
  good(await saveSettings(w.deps, POLICY, OWNER, w.connection, { canSchedule: false }));
  const view = await drafted(w);
  assertEquals(good(await askToSchedule(w.deps, POLICY, w.app, w.access, view.id, FRIDAY)).notAskedBecause, "drafts_only");
  assertEquals(code(await approveNewsletter(w.deps, POLICY, OWNER, { newsletterId: view.id }, seen(view, { sendAt: FRIDAY }))), "drafts_only");
  good(await saveSettings(w.deps, POLICY, OWNER, w.connection, { canSchedule: true }));
  const off = { ...POLICY, scheduling: false };
  assertEquals(good(await askToSchedule(w.deps, off, w.app, w.access, view.id, FRIDAY)).notAskedBecause, "drafts_only");
  const free = await world("freeplan");
  const other = await drafted(free);
  assertEquals(good(await askToSchedule(free.deps, POLICY, free.app, free.access, other.id, FRIDAY)).notAskedBecause, "platform_plan");
  assertEquals(w.db.rows("newsletter_requests"), []);
});

Deno.test("a missing address blocks, and adding it in settings repairs the draft that is already there", async () => {
  const w = await world();
  good(await saveSettings(w.deps, POLICY, OWNER, w.connection, { look: { postalAddress: "" } }));
  const view = await drafted(w);
  assertEquals(view.problems.map((p) => p.code), ["missing_address"]);
  assertEquals(code(await askToSchedule(w.deps, POLICY, w.app, w.access, view.id, FRIDAY)), "missing_address");
  good(await saveSettings(w.deps, POLICY, OWNER, w.connection, { look: { postalAddress: "1 New Street, Exampletown", color: "#B4532A" } }));
  const ready = good(await askToSchedule(w.deps, POLICY, w.app, w.access, view.id, FRIDAY)).view;
  assertEquals([ready.status, ready.problems], ["waiting_for_approval", []]);
  // New look while it waits: the page shows it, and it is not "changed".
  good(await saveSettings(w.deps, POLICY, OWNER, w.connection, { look: { postalAddress: "2 Other Street, Exampletown" } }));
  const open = await page(w, ready.requestId!);
  assert(open.content!.html.includes("2 Other Street"));
  assertEquals(open.changed, []);
  assertEquals(good(await approveNewsletter(w.deps, POLICY, OWNER, { requestId: ready.requestId! }, seen(open))).view.status, "scheduled");
});

Deno.test("reject keeps the draft and the reason; a changed draft is no longer rejected", async () => {
  const w = await world();
  const view = await asked(w);
  assertEquals(code(await rejectRequest(w.deps, { ...OWNER, role: "member" }, view.requestId!, "")), "not_allowed");
  good(await rejectRequest(w.deps, OWNER, view.requestId!, " Say the price too. "));
  const after = await page(w, view.requestId!);
  assertEquals([after.status, after.decided!.note], ["rejected", "Say the price too."]);
  assertEquals((await listNewsletters(w.deps, WORKSPACE))[0].note, "Say the price too.");
  const changed = good(await updateNewsletter(w.deps, POLICY, w.app, w.access, view.id, { body: DRAFT.body + "\n\nIt costs 49 kroner." }));
  assertEquals(changed.view.status, "draft");
});

Deno.test("a test goes to one address and is only current for the text it showed", async () => {
  const w = await world();
  const view = await drafted(w);
  const tested = good(await testNewsletter(w.deps, POLICY, w.app, w.access, view.id, "me@example.test")).view;
  assertEquals([tested.test!.to, tested.test!.current, tested.status], ["me@example.test", true, "draft"]);
  assertEquals(w.platform().tests.length, 1);
  const changed = good(await updateNewsletter(w.deps, POLICY, w.app, w.access, view.id, { subject: "Changed" })).view;
  assertEquals(changed.test!.current, false);
});

Deno.test("which app may use an account: a yes or no per app, and a rule for new ones", async () => {
  const w = await world();
  const key = w.app.app.keyId;
  assertEquals(await appHasAccount(w.deps, WORKSPACE, key), true);
  good(await setAppAccess(w.deps, OWNER, w.connection, key, false));
  assertEquals(await appHasAccount(w.deps, WORKSPACE, key), false);
  assertEquals(await accountsForApp(w.deps, POLICY, WORKSPACE, key), []);
  good(await saveSettings(w.deps, POLICY, OWNER, w.connection, { newApps: false }));
  good(await setAppAccess(w.deps, OWNER, w.connection, key, true));
  assertEquals(await appHasAccount(w.deps, WORKSPACE, key), true);
  assertEquals(await appHasAccount(w.deps, WORKSPACE, "44444444-4444-4444-8444-444444444444"), false);
  // An account the app may not use does not exist for it.
  const view = await drafted(w);
  assertEquals(code(await readNewsletter(w.deps, POLICY, WORKSPACE, [], view.id)), "not_found");
  assertEquals(code(await createNewsletter(w.deps, POLICY, w.app, [], DRAFT)), "not_connected");
});

Deno.test("another workspace sees nothing", async () => {
  const w = await world();
  const view = await asked(w);
  const stranger = "99999999-9999-4999-8999-999999999999";
  assertEquals(await openRequest(w.deps, POLICY, stranger, null, view.requestId!), null);
  assertEquals(code(await readNewsletter(w.deps, POLICY, stranger, null, view.id)), "not_found");
  assertEquals(code(await approveNewsletter(w.deps, POLICY, { ...OWNER, workspaceId: stranger }, { requestId: view.requestId! }, seen(view))), "not_found");
  assertEquals(code(await cancelNewsletter(w.deps, POLICY, { ...w.app, workspaceId: stranger }, w.access, view.id)), "not_found");
  assertEquals(code(await rejectRequest(w.deps, { ...OWNER, workspaceId: stranger }, view.requestId!, "")), "not_found");
  assertEquals(code(await disconnectAccount(w.deps, { ...OWNER, workspaceId: stranger }, w.connection)), "not_found");
});

Deno.test("newsletters made in the platform can be read, not changed", async () => {
  const w = await world();
  const row = (await listNewsletters(w.deps, WORKSPACE, { access: w.access, recent: true }))[0];
  assertEquals([row.madeHere, row.status, row.subject], [false, "sent", "Thank you for this year"]);
  const { view } = good(await readNewsletter(w.deps, POLICY, WORKSPACE, w.access, row.id));
  assertEquals([view.can.cancel, view.can.schedule, view.totals!.delivered], [false, false, 1797]);
  assertEquals(code(await updateNewsletter(w.deps, POLICY, w.app, w.access, row.id, { subject: "x" })), "made_on_platform");
  assertEquals(code(await cancelNewsletter(w.deps, POLICY, w.app, w.access, row.id)), "made_on_platform");
});

Deno.test("a dead sign-in: said plainly, and the same account can be connected again", async () => {
  const w = await world();
  const view = await drafted(w);
  w.db.rows("newsletter_connections")[0].secret = await w.deps.encrypt(JSON.stringify({ kind: "key", key: "expired" }));
  assertEquals(code(await readNewsletter(w.deps, POLICY, WORKSPACE, w.access, view.id)), "reconnect");
  assertEquals((await listConnections(w.deps, POLICY, WORKSPACE))[0].status, "expired");
  assertEquals(code(await createNewsletter(w.deps, POLICY, w.app, w.access, { ...DRAFT, subject: "Later" })), "reconnect");
  const again = good(await connectAccount(w.deps, POLICY, OWNER, { platform: "practice", secret: { kind: "key", key: "bakery" }, canSchedule: true }));
  assertEquals([again.id, again.reconnected], [w.connection, true]);
  assertEquals(good(await readNewsletter(w.deps, POLICY, WORKSPACE, w.access, view.id)).view.status, "draft");
});

Deno.test("practice requires an explicit staging or local origin", () => {
  for (const url of [undefined, "invalid", "https://MCPEmails.com:443/", "https://www.mcpemails.com/path",
    "https://staging.mcpemails.com.example.org", "http://staging.mcpemails.com"]) {
    assertEquals(practiceAllowed(url), false);
  }
  assert(practiceAllowed("https://staging.mcpemails.com/"));
  assert(practiceAllowed("http://localhost:3000"));
});

Deno.test("the practice platform never opens in production", async () => {
  const w = await world();
  const live = { ...w.deps, appUrl: "https://mcpemails.com" };
  assertEquals(code(await connectAccount(live, POLICY, OWNER, { platform: "practice", secret: { kind: "key", key: "x" }, canSchedule: true })), "platform_refused");
  assertEquals(code(await createNewsletter(live, POLICY, w.app, w.access, DRAFT)), "platform_refused");
});

Deno.test("removals: only after an owner says yes, and the addresses are gone afterwards", async () => {
  const w = await world();
  const people = [{ name: "Kari", email: "Kari@example.test", quote: "Please take me off your list" }];
  const { view } = good(await askForRemoval(w.deps, POLICY, w.app, w.access, "regulars", people));
  assertEquals([view.status, view.count, w.platform().off.length], ["waiting_for_approval", 1, 0]);
  assert(!JSON.stringify(w.db.rows("newsletter_requests")).toLowerCase().includes("kari@"));
  assertEquals(good(await askForRemoval(w.deps, POLICY, w.app, w.access, "regulars", people)).view.requestId, view.requestId);
  assertEquals(code(await approveRemoval(w.deps, POLICY, { ...OWNER, role: "member" }, view.requestId)), "not_allowed");
  assertEquals(good(await approveRemoval(w.deps, POLICY, OWNER, view.requestId)), { ok: true, removed: 1, notFound: 0 } as never);
  assertEquals(w.platform().off, [{ listId: "regulars", email: "kari@example.test" }]);
  assertEquals(w.db.rows("newsletter_requests")[0].payload, null);
  assertEquals(code(await approveRemoval(w.deps, POLICY, OWNER, view.requestId)), "already_decided");
  assertEquals(code(await askForRemoval(w.deps, { ...POLICY, removals: false }, w.app, w.access, "regulars", people)), "not_enabled");
});

Deno.test("disconnecting removes the account; what the platform already has stays there", async () => {
  const w = await world();
  const view = await asked(w);
  good(await approveNewsletter(w.deps, POLICY, OWNER, { requestId: view.requestId! }, seen(await page(w, view.requestId!))));
  assertEquals((await listConnections(w.deps, POLICY, WORKSPACE))[0].scheduledCount, 1);
  good(await disconnectAccount(w.deps, OWNER, w.connection));
  assertEquals(await listConnections(w.deps, POLICY, WORKSPACE), []);
  assertEquals(scheduledAt(w), "2027-01-08T08:00:00.000Z");
});
