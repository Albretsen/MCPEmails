// deno-lint-ignore-file no-explicit-any
import { assert, assertEquals } from "jsr:@std/assert@1";
import { brevoServer } from "./brevo-fake.ts";
import { brevoApi, draft, fails, fake, mailchimpApi, mailerliteApi, MAILCHIMP_SECRET, mailjetApi, reply } from "./fake.test.ts";
import { openPlatform, type PlatformDeps } from "./index.ts";
import { PlatformError, type PlatformClient, type DraftInput } from "../contract.ts";
import { md5 } from "./md5.ts";
import { exchangeCode, revoke, signInUrl } from "./oauth.ts";

const KEY = { kind: "key", key: "k", secret: "s" } as const;
const AT = new Date("2027-01-08T08:00:00Z");

/** Creates a draft and reads it back, as the caller of a client does. */
async function create(client: PlatformClient, d: DraftInput) {
  let id = "";
  await client.createDraft(d, (made) => Promise.resolve(void (id = made)));
  return client.read(id, { content: true });
}

Deno.test("md5 matches the published examples", () => {
  assertEquals(md5(""), "d41d8cd98f00b204e9800998ecf8427e");
  assertEquals(md5("abc"), "900150983cd24fb0d6963f7d28e17f72");
  assertEquals(md5("a".repeat(100)), "36a92cc94a9e0fa21f625f8bfb007adf");
});

// ── Errors ────────────────────────────────────────────────────────────────

Deno.test("every refusal has its kind", async () => {
  const cases = [
    [401, {}, "reconnect"],
    [403, { title: "User Disabled" }, "refused"],
    [403, { detail: "Please upgrade your plan to do this." }, "plan"],
    [402, {}, "plan"],
    [404, {}, "not_found"],
    [429, {}, "busy"],
    [400, { detail: "Bad subject." }, "refused"],
    [400, { code: "invalid_parameter", message: "Invalid sender" }, "refused"],
  ] as const;
  for (const [status, body, kind] of cases) {
    const { deps } = fake(() => reply(status, body));
    await fails(() => openPlatform("brevo", KEY, deps).senders(), kind);
  }
});

Deno.test("a 403 means reconnect only when the account itself is read", async () => {
  const no = () => reply(403, { message: "Your user may not do this." });
  const secrets = { mailchimp: MAILCHIMP_SECRET, brevo: KEY, mailerlite: KEY, mailjet: KEY } as const;
  for (const [platform, secret] of Object.entries(secrets)) {
    const id = platform as keyof typeof secrets;
    await fails(() => openPlatform(id, secret, fake(no).deps).account(), "reconnect");
    const error = await fails(() => openPlatform(id, secret, fake(no).deps).recent(5), "refused");
    assertEquals(error.detail, "Your user may not do this.");
    await fails(() => openPlatform(id, secret, fake(() => reply(401)).deps).recent(5), "reconnect");
  }
});

// ── Creating and changing a draft ─────────────────────────────────────────

const PLATFORMS = [
  { platform: "mailchimp", api: mailchimpApi, secret: MAILCHIMP_SECRET, list: "L1", id: "c1", calls: 2 },
  { platform: "brevo", api: brevoApi, secret: KEY, list: "3", id: "5", calls: 1 },
  { platform: "mailerlite", api: mailerliteApi, secret: KEY, list: "3", id: "55", calls: 1 },
  { platform: "mailjet", api: mailjetApi, secret: KEY, list: "3", id: "8", calls: 2 },
] as const;

Deno.test("the id is handed over before anything else is asked, and nothing is read back", async () => {
  for (const p of PLATFORMS) {
    const { deps, calls } = fake(p.api());
    const made: [string, number][] = [];
    await openPlatform(p.platform, p.secret, deps).createDraft(draft(p.list), (id) => {
      made.push([id, calls.length]);
      return Promise.resolve();
    });
    assertEquals(made, [[p.id, 1]], p.platform);
    assertEquals(calls.map((c) => c.method === "GET"), Array(p.calls).fill(false), p.platform);
  }
});

Deno.test("an update reads nothing back", async () => {
  for (const p of PLATFORMS) {
    const { deps, calls } = fake(p.api());
    await openPlatform(p.platform, p.secret, deps).updateDraft(p.id, draft(p.list));
    assertEquals(calls.map((c) => c.method === "GET"), Array(p.calls).fill(false), p.platform);
  }
});

Deno.test("after the first step, a failure means we do not know what was saved", async () => {
  const no = () => reply(400, { detail: "Bad content." });
  for (const p of PLATFORMS.filter((x) => x.calls === 2)) {
    const second = () => {
      let changed = 0;
      const api = p.api();
      return openPlatform(p.platform, p.secret, fake((s) => s.method !== "GET" && ++changed === 2 ? no() : api(s)).deps);
    };
    let id = "";
    const made = await fails(
      () => second().createDraft(draft(p.list), (x) => Promise.resolve(void (id = x))),
      "unknown_outcome",
    );
    assertEquals([id, made.detail], [p.id, "Bad content."]);
    assertEquals((await fails(() => second().updateDraft(p.id, draft(p.list)), "unknown_outcome")).detail, "Bad content.");
  }
});

Deno.test("a refused first step is told as it is, and the caller's own error passes through", async () => {
  for (const p of PLATFORMS) {
    let asked = 0;
    const made = () => Promise.resolve(void asked++);
    const refusing = openPlatform(p.platform, p.secret, fake((s) => s.method === "GET" ? p.api()(s) : reply(400)).deps);
    await fails(() => refusing.createDraft(draft(p.list), made), "refused");
    await fails(() => refusing.updateDraft(p.id, draft(p.list)), "refused");
    assertEquals(asked, 0);
    for (const own of [new Error("the database is down"), new PlatformError(p.platform, "busy")]) {
      const client = openPlatform(p.platform, p.secret, fake(p.api()).deps);
      const caught = await client.createDraft(draft(p.list), () => Promise.reject(own)).then(() => null, (e) => e);
      assert(caught === own, p.platform);
    }
  }
});

Deno.test("the platform's words are cut short and carry no address", async () => {
  const message = `Contact kari.moe@mail.example (kari%40mail.example) is wrong. ${"x".repeat(400)}`;
  const { deps } = fake(() => reply(400, { message }));
  const error = await fails(() => openPlatform("brevo", KEY, deps).senders(), "refused");
  assert(!error.detail!.includes("kari"), error.detail!);
  assertEquals(error.detail!.length, 200);
  assertEquals(error.message, "brevo: refused");
});

Deno.test("a read is tried twice; a change is tried once and is unknown", async () => {
  const broken = [
    () => reply(503),
    () => {
      throw new TypeError("network");
    },
    () => new Response("<html>"),
  ];
  for (const [index, answer] of broken.entries()) {
    const read = fake(answer);
    await fails(() => openPlatform("brevo", KEY, read.deps).senders(), "unavailable");
    // A 200 that cannot be read is not tried again.
    assertEquals(read.calls.length, index === 2 ? 1 : 2);
    const write = fake(answer);
    const upload = openPlatform("mailchimp", MAILCHIMP_SECRET, write.deps).uploadPicture!;
    await fails(() => upload({ name: "a.png", type: "image/png", bytes: new Uint8Array() }), "unknown_outcome");
    assertEquals(write.calls.length, 1);
  }
  // A change whose 2xx answer is not wanted is accepted on the status alone.
  await openPlatform("mailchimp", MAILCHIMP_SECRET, fake(() => new Response("<html>")).deps).schedule("c1", AT);
});

Deno.test("an answer over 5 MB is not taken", async () => {
  const { deps } = fake(() => new Response("x".repeat(5_000_001)));
  await fails(() => openPlatform("brevo", KEY, deps).senders(), "unavailable");
});

Deno.test("an id cannot walk to another endpoint", async () => {
  const { deps, calls } = fake(() => ({}));
  await fails(() => openPlatform("mailchimp", MAILCHIMP_SECRET, deps).read("../lists/L1/members"), "not_found");
  assertEquals(calls.length, 0);
});

// ── Mailchimp ─────────────────────────────────────────────────────────────

Deno.test("Mailchimp: only its own API host gets the token", async () => {
  for (const apiUrl of ["https://evil.example", "https://us1.api.mailchimp.com.evil.example", "http://us1.api.mailchimp.com", ""]) {
    const { deps } = fake(() => ({}));
    await fails(async () => openPlatform("mailchimp", { ...MAILCHIMP_SECRET, apiUrl }, deps), "reconnect");
  }
});

Deno.test("Mailchimp: a draft asks for click tracking only and sends both contents", async () => {
  const { deps, calls } = fake(mailchimpApi());
  const made = await create(openPlatform("mailchimp", MAILCHIMP_SECRET, deps), draft("L1", "7"));
  assertEquals(calls[0].body.tracking, { opens: false, html_clicks: true, text_clicks: false });
  assertEquals(calls[0].body.recipients, { list_id: "L1", segment_opts: { saved_segment_id: 7 } });
  assertEquals(calls[0].body.settings.reply_to, "hello@bakery.example");
  assertEquals(calls[1].body, { html: "<p>Hi</p>", plain_text: "Hi" });
  assertEquals(made.audience, { listId: "L1", partId: "7" });
  assertEquals(made.audienceName, "Regulars: Oslo");
  assertEquals(made.editUrl, "https://us21.admin.mailchimp.com/campaigns/show/?id=99");
});

Deno.test("Mailchimp: a part that did not stick is read as what it is", async () => {
  const api = mailchimpApi({ recipients: { list_id: "L1", list_name: "Regulars" } });
  const made = await create(openPlatform("mailchimp", MAILCHIMP_SECRET, fake(api).deps), draft("L1", "7"));
  assertEquals([made.audience, made.audienceName], [{ listId: "L1", partId: null }, "Regulars"]);
});

Deno.test("Mailchimp: audiences that cannot be named are null", async () => {
  const read = (segment_opts: unknown) =>
    openPlatform("mailchimp", MAILCHIMP_SECRET, fake(mailchimpApi({ recipients: { list_id: "L1", list_name: "R", segment_opts } })).deps)
      .read("c1");
  const age = { condition_type: "TextMerge", op: "is", value: "x" };
  const tag = { condition_type: "StaticSegment", op: "static_is", value: 7 };
  for (const opts of [{ conditions: [age] }, { conditions: [tag, age] }, { prebuilt_segment_id: "subscribed" }]) {
    const c = await read(opts);
    assertEquals(c.audience, null);
    assertEquals(c.audienceName, null);
  }
  assertEquals((await read({ conditions: [tag] })).audience, { listId: "L1", partId: "7" });
  assertEquals((await read({ match: "all", conditions: [] })).audience, { listId: "L1", partId: null });
});

Deno.test("Mailchimp: states, lists, senders and totals", async () => {
  const states = { save: "draft", schedule: "scheduled", sending: "sending", sent: "sent", canceled: "unknown" };
  for (const [status, state] of Object.entries(states)) {
    const c = await openPlatform("mailchimp", MAILCHIMP_SECRET, fake(mailchimpApi({ status })).deps).read("c1");
    assertEquals(c.state, state);
  }
  const { deps, calls } = fake(mailchimpApi());
  const client = openPlatform("mailchimp", MAILCHIMP_SECRET, deps);
  const [list] = await client.lists();
  assertEquals(list.parts, [{ id: "7", kind: "tag", name: "Oslo", people: 214 }]);
  assertEquals(list.reason, "You signed up.");
  assertEquals((await client.senders())[0].verified, true);
  assertEquals((await client.account()).canSchedule, false);
  const results = await client.results("c1");
  assertEquals(results.delivered, 97);
  for (const absent of ["clicked", "unsubscribed", "complaints"]) assert(!(absent in results), absent);
  assert(calls.every((c) => c.method !== "GET" || c.url.searchParams.has("fields")));
});

Deno.test("Mailchimp: scheduling in UTC, only on the quarter, and too late", async () => {
  const ok = fake(() => null);
  await openPlatform("mailchimp", MAILCHIMP_SECRET, ok.deps).schedule("c1", AT);
  assertEquals(ok.calls[0].body, { schedule_time: "2027-01-08T08:00:00Z" });
  await fails(() => openPlatform("mailchimp", MAILCHIMP_SECRET, ok.deps).schedule("c1", new Date("2027-01-08T08:07:00Z")), "refused");
  const api = mailchimpApi({ status: "sent" });
  const late = fake((s) => s.method === "GET" ? api(s) : reply(400, { detail: "Campaign already sent." }));
  await fails(() => openPlatform("mailchimp", MAILCHIMP_SECRET, late.deps).unschedule("c1"), "too_late");
});

Deno.test("Mailchimp: unsubscribe patches the hashed member", async () => {
  const { deps, calls } = fake(() => ({}));
  await openPlatform("mailchimp", MAILCHIMP_SECRET, deps).unsubscribe("L1", "Kari@Mail.Example ");
  assertEquals(calls[0].url.pathname, `/3.0/lists/L1/members/${md5("kari@mail.example")}`);
  assertEquals(calls[0].body, { status: "unsubscribed" });
  const gone = fake(() => reply(404));
  await fails(() => openPlatform("mailchimp", MAILCHIMP_SECRET, gone.deps).unsubscribe("L1", "a@b.example"), "not_found");
});

// ── Brevo ─────────────────────────────────────────────────────────────────

Deno.test("Brevo: the draft, the mirror link and the two kinds of sign-in", async () => {
  const { deps, calls } = fake(brevoApi());
  const made = await create(openPlatform("brevo", KEY, deps), draft("3"));
  assertEquals(calls[0].headers["api-key"], "k");
  assertEquals(calls[0].body.mirrorActive, true);
  assertEquals(calls[0].body.recipients, { listIds: [3] });
  assert(!("textContent" in calls[0].body));
  assertEquals(made.audience, { listId: "3", partId: null });
  const signedIn = fake(brevoApi());
  await openPlatform("brevo", { kind: "oauth", accessToken: "t" }, signedIn.deps).senders();
  assertEquals(signedIn.calls[0].headers.authorization, "Bearer t");
});

Deno.test("Brevo: an emptied preview text is emptied at Brevo too", async () => {
  const server = brevoServer();
  const client = openPlatform("brevo", KEY, { ...fake(() => ({})).deps, fetch: server.fetch });
  await client.createDraft(draft("3"), () => Promise.resolve());
  assertEquals((await client.read("5")).previewText, "On the shelf");
  await client.updateDraft("5", { ...draft("3"), previewText: "" });
  assertEquals((await client.read("5")).previewText, "");
  // A new draft still leaves the field out.
  const { deps, calls } = fake(brevoApi());
  await openPlatform("brevo", KEY, deps).createDraft({ ...draft("3"), previewText: "" }, () => Promise.resolve());
  assert(!("previewText" in calls[0].body));
});

Deno.test("Brevo: an ineligible test inbox gets a clear reason without adding it to a list", async () => {
  const message = "Test emails cannot be sent to non-existent/blacklisted/without-contact-list users";
  const { deps, calls } = fake(() => reply(400, { code: "invalid_parameter", message }));
  const why = await fails(() => openPlatform("brevo", KEY, deps).sendTest("5", "me@bakery.test"), "refused");
  assertEquals(why.detail, "Choose a connected inbox that is already a contact on a Brevo list and can receive email.");
  assertEquals(calls.length, 1);
});

Deno.test("Brevo: several lists, segments or exclusions are no audience", async () => {
  for (const recipients of [{ lists: [3, 4] }, { lists: [3], exclusionLists: [4] }, { lists: [3], segments: [1] }, { lists: [] }]) {
    const c = await openPlatform("brevo", KEY, fake(brevoApi({ recipients })).deps).read("5");
    assertEquals(c.audience, null);
    assertEquals(c.audienceName, null);
  }
});

Deno.test("Brevo: states, unschedule and totals only once sent", async () => {
  for (const [status, state] of [["queued", "scheduled"], ["in_process", "sending"], ["suspended", "paused"], ["in_review", "unknown"]]) {
    assertEquals((await openPlatform("brevo", KEY, fake(brevoApi({ status })).deps).read("5")).state, state);
  }
  const ok = fake(brevoApi({ status: "suspended", scheduledAt: AT.toISOString() }));
  const client = openPlatform("brevo", KEY, ok.deps);
  await client.unschedule("5");
  assertEquals(ok.calls[0].body, { status: "suspended" });
  assertEquals((await client.read("5")).sendAt, null);
  await fails(() => openPlatform("brevo", KEY, fake(brevoApi({ status: "sent" })).deps).unschedule("5"), "too_late");
  await fails(() => openPlatform("brevo", KEY, fake(brevoApi({ status: "queued" })).deps).unschedule("5"), "unknown_outcome");
  assertEquals(Object.keys(await openPlatform("brevo", KEY, fake(brevoApi()).deps).results("5")), ["asOf"]);
  const sent = brevoApi({ status: "sent", statistics: { globalStats: { delivered: 9 }, linksStats: {} } });
  const results = await openPlatform("brevo", KEY, fake(sent).deps).results("5");
  assertEquals(Object.keys(results).sort(), ["asOf", "delivered"]);
});

Deno.test("Brevo: an address that is not on the list is not found", async () => {
  for (const answer of [{ contacts: { success: [], failure: ["x"] } }, reply(400, { message: "Contact already removed from list and/or does not exist" })]) {
    const { deps } = fake(() => answer);
    await fails(() => openPlatform("brevo", KEY, deps).unsubscribe("3", "a@b.example"), "not_found");
  }
});

Deno.test("Brevo: a sign-in about to end is renewed once, and the stored secret is used", async () => {
  const api = brevoApi();
  const { deps, calls } = fake((s) =>
    s.url.host === "oauth.brevo.com" ? { access_token: "new", expires_in: 3600 } : api(s)
  );
  const stored: unknown[] = [];
  deps.renewed = (next, old) => {
    stored.push(next, old);
    return Promise.resolve({ kind: "oauth", accessToken: "from-store" });
  };
  const old = { kind: "oauth", accessToken: "old", refreshToken: "r", expiresAt: "2027-01-04T10:01:00Z" } as const;
  const client = openPlatform("brevo", old, deps);
  await Promise.all([client.senders(), client.senders()]);
  assertEquals(calls.filter((c) => c.url.host === "oauth.brevo.com").length, 1);
  assertEquals(calls[0].body, { grant_type: "refresh_token", client_id: "client-1", refresh_token: "r" });
  assertEquals((stored[0] as any).refreshToken, "r");
  assertEquals(calls.at(-1)!.headers.authorization, "Bearer from-store");
});

// ── MailerLite ────────────────────────────────────────────────────────────

Deno.test("MailerLite: draft, UTC schedule, no test", async () => {
  const { deps, calls } = fake(mailerliteApi());
  const client = openPlatform("mailerlite", KEY, deps);
  const made = await create(client, draft("3"));
  assertEquals(calls[0].body.groups, ["3"]);
  assertEquals(made.audience, { listId: "3", partId: null });
  assertEquals(made.html, null);
  await client.schedule("55", AT);
  assertEquals(calls.at(-1)!.body.schedule, { date: "2027-01-08", hours: "08", minutes: "00", timezone_id: 2 });
  assertEquals((await fails(() => client.sendTest("55", "a@b.example"), "refused")).detail, "no_test");
  assertEquals((await client.senders())[0].email, "hello@bakery.example");
});

Deno.test("MailerLite: several groups or segments are no audience", async () => {
  const rule = (kind: string, ids: string[]) => ({ operator: "in_any", args: [kind, ids] });
  for (const campaign of [
    { filter: [[rule("groups", ["3", "4"])]] },
    { filter: [[rule("segments", ["9"])]] },
    { filter: [[rule("groups", ["3"])], [rule("groups", ["4"])]] },
    { groups: [{ id: "3" }, { id: "4" }] },
    { segments: [{ id: "9" }] },
    { filter: [] },
  ]) {
    const c = await openPlatform("mailerlite", KEY, fake(mailerliteApi(campaign)).deps).read("55");
    assertEquals(c.audience, null, JSON.stringify(campaign));
  }
});

Deno.test("MailerLite: only \"is in\" rules name a group", async () => {
  const read = async (operator: string) => {
    const filter = [[{ operator, args: ["groups", ["3"]] }]];
    return (await openPlatform("mailerlite", KEY, fake(mailerliteApi({ filter })).deps).read("55")).audience;
  };
  for (const operator of ["not_in_any", "not_in_all", "not_in", ""]) assertEquals(await read(operator), null, operator);
  for (const operator of ["in_any", "in_all"]) assertEquals(await read(operator), { listId: "3", partId: null }, operator);
});

Deno.test("MailerLite: content that is not in the answer is not told", async () => {
  const read = async (content: unknown) => {
    const emails = [{ subject: "S", from: "hello@bakery.example", ...(content === undefined ? {} : { content }) }];
    const client = openPlatform("mailerlite", KEY, fake(mailerliteApi({ emails })).deps);
    return (await client.read("55", { content: true })).html;
  };
  assertEquals(await read("<p>Hi</p>"), "<p>Hi</p>");
  for (const content of [undefined, null, "", { html: "x" }]) assertEquals(await read(content), null);
});

Deno.test("MailerLite: states, UTC times and totals", async () => {
  const c = await openPlatform("mailerlite", KEY, fake(mailerliteApi({ status: "ready", scheduled_for: "2027-01-08 08:00:00" })).deps)
    .read("55");
  assertEquals([c.state, c.sendAt], ["scheduled", "2027-01-08T08:00:00.000Z"]);
  const sent = fake(mailerliteApi({ status: "sent", stats: { sent: 5 } }));
  assertEquals(Object.keys(await openPlatform("mailerlite", KEY, sent.deps).results("55")).sort(), ["asOf", "recipients"]);
});

Deno.test("MailerLite: an unknown address is never added", async () => {
  const unknown = fake(() => reply(404));
  await fails(() => openPlatform("mailerlite", KEY, unknown.deps).unsubscribe("3", "a@b.example"), "not_found");
  assertEquals(unknown.calls.length, 1);
  const elsewhere = fake(() => ({ data: { id: "77", groups: [{ id: "4" }] } }));
  await fails(() => openPlatform("mailerlite", KEY, elsewhere.deps).unsubscribe("3", "a@b.example"), "not_found");
  assertEquals(elsewhere.calls.length, 1);
});

// ── Mailjet ───────────────────────────────────────────────────────────────

Deno.test("Mailjet: Basic auth, two calls for a draft, ids as strings", async () => {
  const { deps, calls } = fake(mailjetApi());
  const made = await create(openPlatform("mailjet", KEY, deps), draft("3"));
  assertEquals(calls[0].headers.authorization, `Basic ${btoa("k:s")}`);
  assertEquals(calls[0].body.ContactsListID, 3);
  assertEquals(calls[1].body, { "Html-part": "<p>Hi</p>", "Text-part": "Hi" });
  assertEquals([made.id, made.audience], ["8", { listId: "3", partId: null }]);
  assertEquals((await openPlatform("mailjet", KEY, deps).senders()).length, 1);
});

Deno.test("Mailjet: a segment is no audience; states and totals", async () => {
  const read = (campaign: Record<string, unknown>) =>
    openPlatform("mailjet", KEY, fake(mailjetApi(campaign)).deps).read("8");
  assertEquals((await read({ SegmentationID: 4 })).audience, null);
  assertEquals((await read({ Status: 1 })).sendAt, "2027-01-08T08:00:00.000Z");
  assertEquals((await read({ Status: 3 })).state, "unknown");
  await fails(() => read({ Status: -2 }), "not_found");
  const results = await openPlatform("mailjet", KEY, fake(mailjetApi({ Status: 2 })).deps).results("8");
  assertEquals(Object.keys(results).sort(), ["asOf", "delivered"]);
});

// ── Sign-in ───────────────────────────────────────────────────────────────

Deno.test("sign-in addresses and code exchange", async () => {
  const o = { clientId: "c", redirectUri: "https://app.example/cb", state: "st", codeChallenge: "ch" };
  const brevo = new URL(signInUrl("brevo", o));
  assertEquals(brevo.searchParams.get("code_challenge_method"), "S256");
  assert(signInUrl("mailchimp", o).startsWith("https://login.mailchimp.com/oauth2/authorize?"));
  const now = () => new Date("2027-01-04T10:00:00Z");
  const exchange = { code: "x", clientId: "c", redirectUri: "r", now };
  const mc = fake((s) =>
    s.url.pathname.endsWith("metadata") ? { api_endpoint: "https://us2.api.mailchimp.com" } : { access_token: "a" }
  );
  assertEquals(await exchangeCode("mailchimp", { ...exchange, clientSecret: "s", fetch: mc.deps.fetch }), {
    kind: "oauth",
    accessToken: "a",
    apiUrl: "https://us2.api.mailchimp.com",
  });
  assertEquals(mc.calls[1].headers.authorization, "OAuth a");
  const evil = fake((s) => s.url.pathname.endsWith("metadata") ? { api_endpoint: "https://evil.example" } : { access_token: "a" });
  await fails(() => exchangeCode("mailchimp", { ...exchange, fetch: evil.deps.fetch }), "reconnect");
  const br = fake(() => ({ access_token: "a", refresh_token: "r", expires_in: 3600 }));
  const secret = await exchangeCode("brevo", { ...exchange, codeVerifier: "v", fetch: br.deps.fetch });
  assert(!("client_secret" in br.calls[0].body));
  assertEquals((secret as any).expiresAt, "2027-01-04T11:00:00.000Z");
  await revoke("brevo", secret, { fetch: br.deps.fetch, env: br.deps.env });
  assertEquals(br.calls[1].body, { client_id: "client-1", token: "r" });
  await fails(() => exchangeCode("brevo", { ...exchange, fetch: fake(() => reply(400, { error: "invalid_grant" })).deps.fetch }), "reconnect");
});

// ── The practice platform ─────────────────────────────────────────────────

function practiceWorld() {
  const memory = new Map<string, string>();
  let time = Date.parse("2027-01-04T10:00:00Z");
  const deps: PlatformDeps = {
    fetch: () => Promise.reject(new Error("the practice platform never calls out")),
    now: () => new Date(time),
    env: () => undefined,
    practice: {
      read: (k) => Promise.resolve(JSON.parse(memory.get(k) ?? "null")),
      write: (k, data) => Promise.resolve(void memory.set(k, JSON.stringify(data))),
    },
  };
  return {
    open: (key = "practice-bakery") => openPlatform("practice", { kind: "key", key }, deps),
    pass: (ms: number) => time += ms,
  };
}

Deno.test("practice: a newsletter's life", async () => {
  const world = practiceWorld();
  const client = world.open();
  assertEquals((await client.recent(10)).map((c) => c.state), ["sent", "sent", "sent", "sent"]);
  assertEquals((await client.lists())[0].parts.map((p) => p.people), [214, 903]);
  const made = await create(client, draft("regulars", "oslo"));
  assertEquals((await client.read(made.id)).audience, made.audience);
  await client.sendTest(made.id, "me@bakery.example");
  await client.schedule(made.id, AT);
  assertEquals((await client.read(made.id)).state, "scheduled");
  await fails(() => client.updateDraft(made.id, draft("regulars")), "too_late");
  await client.unschedule(made.id);
  assertEquals((await client.read(made.id)).state, "draft");
  await client.schedule(made.id, AT);
  world.pass(AT.getTime() - Date.parse("2027-01-04T10:00:00Z") + 60_000);
  assertEquals((await client.read(made.id)).state, "sending");
  assertEquals(Object.keys(await client.results(made.id)), ["asOf"]);
  await fails(() => client.unschedule(made.id), "too_late");
  world.pass(60_000);
  assertEquals((await client.read(made.id)).state, "sent");
  assert((await client.results(made.id)).delivered! > 800);
});

Deno.test("practice: the keys that rehearse trouble", async () => {
  const world = practiceWorld();
  await fails(() => world.open("expired").account(), "reconnect");
  assertEquals((await world.open("freeplan").account()).canSchedule, false);
  for (const [key, kind, state] of [["freeplan", "plan", "draft"], ["busy", "busy", "draft"], ["unclear", "unknown_outcome", "scheduled"], ["silent", "unknown_outcome", "draft"]] as const) {
    const client = world.open(key);
    const made = await create(client, draft("classes"));
    await fails(() => client.schedule(made.id, AT), kind);
    assertEquals((await client.read(made.id)).state, state, key);
  }
  const two = world.open("twolists");
  const made = await create(two, draft("classes"));
  assertEquals([made.audience, (await two.read(made.id)).audience], [null, null]);
});
