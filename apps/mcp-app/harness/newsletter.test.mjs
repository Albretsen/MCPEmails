#!/usr/bin/env node
// ---------------------------------------------------------------------------
// The newsletter card, driven through the REAL card.
//
//   node harness/newsletter.test.mjs
//
// Boots `main.tsx` into jsdom, plays the host (pushes a plain newsletter tool
// answer, answers `newsletter_read` / `newsletter_test`) and reads the screen.
// Pinned: the words and at most two actions per state, hostile input stays
// text and only https links open, a re-mounted card offers nothing until it
// has re-read, a failed read says so, the test button, the 10 second gap, the
// one model-context line per change, and an older card folding.
//
// DEPENDENCIES: esbuild and jsdom from the root node_modules. example.com only.
// ---------------------------------------------------------------------------

import { build } from "esbuild";
import { JSDOM } from "jsdom";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const appRoot = resolve(here, "..");
const OUT = resolve(appRoot, "dist/newsletter.bundle.mjs");

const groups = [];
let current = null;
function group(name) {
  current = { name, checks: [] };
  groups.push(current);
}
function expect(label, actual, wanted) {
  current.checks.push({ label, actual, wanted, ok: Object.is(actual, wanted) });
}
const expectJson = (label, actual, wanted) => expect(label, JSON.stringify(actual), JSON.stringify(wanted));
const after = (ms) => new Promise((r) => setTimeout(r, ms));
const settle = () => after(40);

function answer(over = {}) {
  return {
    schema_version: 1,
    card: "newsletter",
    kind: "newsletter",
    status: "waiting_for_approval",
    sent_to_list: false,
    say: "Not scheduled yet.",
    checked_at: new Date(Date.now()).toISOString(),
    newsletter_id: "nl_1",
    revision: "r1",
    platform: { key: "mailchimp", name: "Mailchimp" },
    account_name: "Example Bakery",
    time_zone: "Europe/Oslo",
    list: { name: "Regulars", part_name: null, people: 1842, people_when_asked: 1842 },
    from: { name: "Example Bakery", email: "hello@example.com" },
    subject: "A new rye loaf",
    preview_text: "On the shelf from today.",
    excerpt: "Hi, we have been working on a new rye loaf.",
    words: 90,
    facts_to_check: [
      { text: "13 February", kind: "date" }, { text: "09:00", kind: "time" }, { text: "kr 49", kind: "price" },
      { text: "12", kind: "number", context: "12 places" }, { text: "20 %", kind: "percent" },
    ],
    links: [{ label: "Book", host: "harbourlane.example", url: "https://harbourlane.example/book" }],
    pictures_to_add: [],
    checks: { unsubscribe_link: true, postal_address: true, verified_sender: true },
    problems: [],
    send_at: "2027-01-08T09:00:00+01:00",
    send_at_label: "Fri 8 January 2027, 09:00 (Europe/Oslo)",
    sent_at_label: null,
    test: null,
    approval: {
      review_url: "https://app.example.com/approvals/a1",
      expires_at: "2027-01-08T08:45:00+01:00",
      expires_at_label: "Fri 8 January, 08:45",
      decided_at_label: null,
      note: null,
    },
    cancel_until_label: null,
    totals: null,
    edit_url: "https://mail.example.com/edit/1",
    view_url: "https://app.example.com/newsletters/nl_1",
    can: { test: true, approve: true, cancel: false },
    ...over,
  };
}
const removal = (over = {}) => ({
  schema_version: 1,
  card: "newsletter",
  kind: "unsubscribe",
  sent_to_list: false,
  say: "Nobody is removed yet.",
  status: "waiting_for_approval",
  removed: false,
  request_id: "rq_1",
  platform: { key: "mailchimp", name: "Mailchimp" },
  list: { name: "Regulars" },
  people: [{ name: "Kari Moe", email: "kari@example.com", quote: "Please take me off." }],
  review_url: "https://app.example.com/approvals/rq_1",
  expires_at_label: "Fri 8 January, 09:00",
  can: { test: false, approve: true, cancel: false },
  ...over,
});
const ok = (sc) => ({ content: [{ type: "text", text: "Not sent." }], structuredContent: sc });

// One bus for every card frame. Node's own BroadcastChannel builds its events
// from the global `Event`, which each card here replaces with jsdom's.
const channels = new Set();
class Channel {
  constructor() {
    channels.add(this);
  }
  postMessage(data) {
    for (const c of channels) if (c !== this) setTimeout(() => c.onmessage?.({ data }), 0);
  }
  close() {
    channels.delete(this);
  }
}

function installDom(tools) {
  const dom = new JSDOM("<!doctype html><html><body><div id=root></div></body></html>", {
    pretendToBeVisual: true,
    url: "https://card.test/",
  });
  const w = dom.window;
  const calls = [];
  const opened = [];
  const context = [];
  const deliver = (message) =>
    queueMicrotask(() => w.dispatchEvent(new w.MessageEvent("message", { data: message, source: w })));
  const reply = (id, result) => deliver({ jsonrpc: "2.0", id, result });

  w.postMessage = (message) => {
    const { method, id, params } = message;
    if (method === "ui/initialize") {
      reply(id, {
        protocolVersion: "2026-01-26",
        hostInfo: { name: "scripted-host", version: "0.0.1" },
        hostCapabilities: { openLinks: {}, updateModelContext: { text: {} } },
        hostContext: { theme: "light", displayMode: "inline" },
      });
    } else if (method === "tools/call") {
      calls.push({ name: params.name, args: params.arguments });
      Promise.resolve(tools[params.name]?.(params.arguments)).then((r) =>
        r ? reply(id, r) : deliver({ jsonrpc: "2.0", id, error: { code: -32603, message: "no" } }));
    } else if (id !== undefined && method) {
      if (method === "ui/open-link") opened.push(params.url);
      if (method === "ui/update-model-context") context.push(params.content[0].text);
      reply(id, {});
    }
  };
  w.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  const observers = new Set();
  w.IntersectionObserver = class {
    constructor(cb) { this.cb = cb; }
    observe() { observers.add(this.cb); }
    disconnect() { observers.delete(this.cb); }
  };
  w.BroadcastChannel = Channel;
  for (const key of ["window", "document", "Node", "Event", "MessageChannel", "ResizeObserver", "localStorage", "sessionStorage", "navigator"]) {
    Object.defineProperty(globalThis, key, { value: w[key], configurable: true, writable: true });
  }
  for (const key of ["cancelAnimationFrame", "getComputedStyle", "requestAnimationFrame"]) {
    globalThis[key] = w[key].bind(w);
  }
  return { w, calls, opened, context, tools, deliver,
    scroll: (isIntersecting) => observers.forEach((cb) => cb([{ isIntersecting }])),
  };
}

let instance = 0;
const mounted = [];
async function card(sc, tools = {}) {
  const host = installDom(tools);
  const mod = await import(`${pathToFileURL(OUT).href}?i=${++instance}`);
  const root = globalThis.document.getElementById("root");
  const until = Date.now() + 2000;
  while (!mod.getState().connected && Date.now() < until) await after(5);
  host.deliver({ jsonrpc: "2.0", method: "ui/notifications/tool-input", params: { arguments: {} } });
  await settle();
  host.deliver({ jsonrpc: "2.0", method: "ui/notifications/tool-result", params: ok(sc) });
  await settle();
  const buttons = () => [...root.querySelectorAll("button")];
  const c = {
    ...host,
    root,
    text: () => root.textContent,
    actions: () => [...root.querySelectorAll(".acts button")].map((b) => b.textContent),
    button: (label) => buttons().find((b) => b.textContent.startsWith(label)),
    status: () => root.querySelector('[role="status"]')?.textContent,
    focus: async () => {
      host.w.dispatchEvent(new host.w.Event("focus"));
      await settle();
    },
  };
  mounted.push(() => {
    mod.disarmResultWatchdog();
    mod.render(null, root);
  });
  return c;
}
const done = () => mounted.splice(0).forEach((f) => f());
const old = (over) => answer({ checked_at: new Date(Date.now() - 3_600_000).toISOString(), ...over });

async function main() {
  mkdirSync(dirname(OUT), { recursive: true });
  await build({
    stdin: {
      contents:
        'import "./src/main";\n' +
        'export { getState, disarmResultWatchdog } from "./src/store";\n' +
        'export { render } from "preact";\n',
      resolveDir: appRoot,
      sourcefile: "newsletter-entry.ts",
      loader: "ts",
    },
    bundle: true,
    format: "esm",
    platform: "neutral",
    target: "es2022",
    jsx: "automatic",
    jsxImportSource: "preact",
    loader: { ".css": "text" },
    logOverride: { "ignored-bare-import": "silent" },
    outfile: OUT,
  });

  group("1. waiting: rows, check line, approve only opens the page");
  {
    const c = await card(answer());
    expect("no read for a fresh answer", c.calls.length, 0);
    expect("status", c.status(), "Waiting for your approval");
    expectJson("two actions", c.actions(), ["Review and approve ↗", "Send me a test"]);
    expect("people", /Regulars · 1,842 people/.test(c.text()), true);
    expect("four facts, the rest counted", /Review “13 February” · Review “09:00” · Review “kr 49” · Review number “12” in “12 places” and 2 more on the review page/.test(c.text()), true);
    expect("checks", /Unsubscribe link, postal address, verified sender/.test(c.text()), true);
    c.button("Review and approve").click();
    await settle();
    expectJson("opens the review page", c.opened, ["https://app.example.com/approvals/a1"]);
    expect("and calls no tool", c.calls.length, 0);
    done();
  }

  group("2. each other state: its words and actions");
  {
    const cases = [
      [{ status: "draft", approval: null, send_at_label: null, can: { test: true, approve: false, cancel: false } },
        "Draft. Not scheduled", ["Send me a test", "Open in Mailchimp"], /Saved in Mailchimp\. Nothing went to the list\./],
      [{ status: "draft", test: { to: "me@example.com", at: "x", at_label: "14:20", current: true }, can: { test: true, approve: false, cancel: false } },
        "Draft. Not scheduled", ["Send me a test", "Open in Mailchimp"], /Mailchimp accepted the last test for me@example\.com, 14:20\./],
      [{ status: "draft", not_asked_because: "drafts_only", can: { test: false, approve: false, cancel: false } },
        "Draft. Not scheduled", ["Open in Mailchimp"], /Saved in Mailchimp/],
      [{ status: "scheduled", can: { test: false, approve: false, cancel: true } },
        "Scheduled. Not sent yet", ["Cancel or change"], /Mailchimp sends it Fri 8 January/],
      [{ status: "rejected", approval: { ...answer().approval, note: "move the class up" }, can: { test: false, approve: false, cancel: false } },
        "Rejected. No list send", ["Open in Mailchimp"], /Note: move the class up/],
      [{ status: "expired" }, "Approval expired. No list send", ["Open in Mailchimp"], /Nobody approved before the send time/],
      [{ status: "cancelled" }, "List send cancelled. Draft saved", ["Open in Mailchimp"], /Not scheduled/],
      [{ status: "sending" }, "Mailchimp is sending", ["See status"], /A new rye loaf/],
      [{ status: "unknown" }, "Status unknown", ["Check again", "Open in Mailchimp"], /Regulars/],
      [{ status: "gone", edit_url: null }, "No longer in Mailchimp", [], /Regulars/],
    ];
    for (const [over, words, actions, line] of cases) {
      // `can.approve` stays true where not overridden: the status gates it too.
      const c = await card(answer(over));
      expect(`${words}: status`, c.status(), words);
      expectJson(`${words}: actions`, c.actions(), actions);
      expect(`${words}: line`, line.test(c.text()), true);
      done();
    }
  }

  group("3. sent: four numbers, only the ones given, as of");
  {
    const c = await card(answer({
      status: "sent", sent_to_list: true, sent_at_label: "Fri 8 January, 09:00",
      totals: { delivered: 1811, clicked: 212, unsubscribed: 6, as_of_label: "16:10" },
    }));
    expect("status", c.status(), "Sent Fri 8 January, 09:00");
    expectJson("numbers", [...c.root.querySelectorAll(".nl-nums dd")].map((n) => n.textContent), ["1,811", "212", "6"]);
    expect("no invented zero", /Not delivered/.test(c.text()), false);
    expect("as of", /As of 16:10/.test(c.text()), true);
    expectJson("one action", c.actions(), ["See results"]);
    done();
  }

  group("4. problems that block, a failed check, a removal request");
  {
    const c = await card(answer({
      checks: { unsubscribe_link: true, postal_address: false, verified_sender: true },
      problems: [{ code: "no_people", blocks: true, text: "The list has nobody on it." }, { code: "dead_link", blocks: false, text: "A link did not answer." }],
      can: { test: true, approve: false, cancel: false },
    }));
    expect("missing address in words", /No postal address/.test(c.text()), true);
    expect("blocking problem", /The list has nobody on it\./.test(c.text()), true);
    expect("a warning is listed too, in its own tone", [...c.root.querySelectorAll('[data-tone="warning"]')].some((n) => /did not answer/.test(n.textContent)), true);
    expect("no approve button", c.button("Review and approve"), undefined);
    done();
  }
  {
    const c = await card(answer({
      checks: { unsubscribe_link: true, postal_address: false, verified_sender: true },
      problems: [{ code: "missing_address", blocks: true, text: "Add a postal address." }],
    }));
    expect("said once, in the problem's words", /No postal address/.test(c.text()), false);
    expect("the problem", /Add a postal address\./.test(c.text()), true);
    done();
  }
  {
    const c = await card(answer({ checks: { unsubscribe_link: true, postal_address: true, verified_sender: null } }));
    expect("an unknown sender is neither passed nor failed", /sender/i.test(c.text().replace(/Sender:?/, "")) && /verified/.test(c.text()), false);
    done();
  }
  {
    const people = Array.from({ length: 7 }, (_, i) => ({ name: `P${i}`, email: `p${i}@example.com`, quote: "Stop." }));
    const c = await card(removal({ people }), { newsletter_read: () => ok(removal({ people })) });
    expect("title", /Take 7 people off the list/.test(c.text()), true);
    expect("five people", c.root.querySelectorAll(".nl-people li").length, 5);
    expect("the rest counted", /and 2 more on the review page/.test(c.text()), true);
    expectJson("re-read by request id (no checked_at)", c.calls, [{ name: "newsletter_read", args: { request_id: "rq_1" } }]);
    expectJson("one action", c.actions(), ["Review and approve ↗"]);
    done();
  }
  {
    const c = await card(removal(), { newsletter_read: () => ok(removal({ status: "done", removed: true, can: { test: false, approve: false, cancel: false } })) });
    expect("done", c.status(), "Taken off the list");
    expectJson("no actions", c.actions(), []);
    expect("singular", /Take 1 person off the list/.test(c.text()), true);
    done();
  }

  group("5. hostile input stays text; only https opens; bad shapes are refused");
  {
    const bad = '<img src=x onerror="alert(1)">';
    const c = await card(answer({
      subject: bad, excerpt: bad.repeat(100), list: { name: bad, people: "many" }, facts_to_check: "nope",
      links: [{ host: "evil.example", url: "javascript:alert(1)" }],
      approval: { review_url: "javascript:alert(1)" }, edit_url: "http://mail.example.com", view_url: 7,
    }));
    expect("no element from data", c.root.querySelector("img, a, script"), null);
    expect("shown as text", c.text().includes(bad), true);
    expect("excerpt capped", c.root.querySelector(".nl-excerpt").textContent.length, 400);
    expect("no approve without https", c.button("Review and approve"), undefined);
    expect("no platform link over http", c.button("Open in"), undefined);
    expect("no people count from a string", /people/.test(c.text()), false);
    done();
  }
  for (const over of [{ status: "scheduled_and_sent" }, { newsletter_id: 5 }, { schema_version: 2 }]) {
    const c = await card(answer(over));
    expect(`${JSON.stringify(over)}: no card`, c.root.querySelector(".nl"), null);
    expect(`${JSON.stringify(over)}: says so`, /could not be displayed/.test(c.text()), true);
    done();
  }

  group("6. a re-mounted card: nothing to press until it has re-read");
  {
    let release;
    const c = await card(old(), { newsletter_read: () => new Promise((r) => (release = r)) });
    expectJson("reads on mount", c.calls, [{ name: "newsletter_read", args: { newsletter_id: "nl_1" } }]);
    expect("checking", c.status(), "Checking latest status…");
    expectJson("no buttons", c.actions(), []);
    release(ok(answer({ status: "scheduled", can: { test: false, approve: false, cancel: true } })));
    await settle();
    expect("new state", c.status(), "Scheduled. Not sent yet");
    expectJson("new actions", c.actions(), ["Cancel or change"]);
    expect("one context line", c.context.length, 1);
    expect("facts only", c.context[0], "MCPEmails newsletter card: newsletter nl_1 has status scheduled. Sent to the list: no.");
    done();
  }

  group("7. a failed read, and the gap between reads");
  {
    let works = false;
    const c = await card(old(), { newsletter_read: () => (works ? ok(answer()) : undefined) });
    expect("says so", /Could not check this newsletter/.test(c.text()), true);
    expectJson("only Check again", c.actions(), ["Check again"]);
    await c.focus();
    expect("focus inside 10 s reads nothing", c.calls.length, 1);
    works = true;
    c.button("Check again").click();
    await settle();
    expect("the button reads", c.calls.length, 2);
    expect("approve is back", !!c.button("Review and approve"), true);
    await c.focus();
    expect("still inside the gap", c.calls.length, 2);
    const real = Date.now;
    Date.now = () => real() + 11_000;
    await c.focus();
    Date.now = real;
    expect("after 10 s, one read", c.calls.length, 3);
    done();
  }
  {
    const c = await card(old(), { newsletter_read: () => ok(answer({ newsletter_id: "other" })) });
    expect("another newsletter's answer is a failed read", c.status(), "Not checked");
    done();
  }

  group("8. the test button");
  {
    let release;
    const tested = answer({ test: { to: "me@example.com", at: "t1", at_label: "14:20", current: true } });
    const c = await card(answer(), { newsletter_test: () => new Promise((r) => (release = r)) });
    c.button("Send me a test").click();
    await settle();
    c.button("Sending a test").click();
    await settle();
    expectJson("one call, the id only", c.calls, [{ name: "newsletter_test", args: { newsletter_id: "nl_1" } }]);
    release(ok(tested));
    await settle();
    expectJson("actions back", c.actions(), ["Review and approve ↗", "Send me a test"]);
    expect("context line for the test", c.context.length, 1);
    c.button("Send me a test").click();
    await settle();
    release({ isError: true, content: [{ type: "text", text: "No test was made. Send it from Mailchimp." }] });
    await settle();
    expect("the server's words", /No test was made/.test(c.text()), true);
    done();
  }

  group("9. a newer card folds the older one, in either mount order");
  {
    const t = Date.now();
    const at = (ms) => answer({ checked_at: new Date(t - ms).toISOString() });
    const a = await card(at(5000));
    const other = await card(answer({ newsletter_id: "nl_2" }));
    const b = await card(at(0));
    await settle();
    expect("older folded", /Newer version below/.test(a.text()), true);
    expectJson("with no buttons", a.actions(), []);
    expect("newer is not", /Newer version below/.test(b.text()), false);
    expect("another newsletter is not", /Newer version below/.test(other.text()), false);
    done();
  }
  {
    const t = Date.now();
    const b = await card(answer({ newsletter_id: "nl_3", checked_at: new Date(t).toISOString() }));
    const a = await card(answer({ newsletter_id: "nl_3", checked_at: new Date(t - 5000).toISOString() }));
    await after(150);
    expect("older mounted later folds too", /Newer version below/.test(a.text()), true);
    expect("newer stays", /Newer version below/.test(b.text()), false);
    done();
  }

  group("10. a removal: who was taken off so far is always said");
  {
    const counts = (removed_count, not_found_count = 0) => ({ removed_count, not_found_count, untrusted_content: true });
    const none = { test: false, approve: false, cancel: false };
    const cases = [
      [{ status: "waiting_for_approval", ...counts(2) }, "Waiting for your approval", ["Review and approve ↗"],
        /2 people were removed so far\.Nobody else is removed until/, /Nobody is removed until/],
      [{ status: "rejected", can: none, ...counts(2) }, "Rejected. 2 people removed", [],
        /2 people were removed\. The others are still on the list\./, /Nobody/],
      [{ status: "expired", can: none, ...counts(1, 1) }, "Closed. 1 person removed", [],
        /1 person was removed\. The others are still on the list\.1 person was not on the list\./, /Nobody|Take \d/],
      [{ status: "done", removed: true, people: [], can: none, ...counts(3) }, "Taken off the list", [],
        /Take people off the list.*3 people were removed\./, /Take 0|still on the list/],
      [{ status: "done", people: [], can: none, ...counts(0, 2) }, "Nobody removed", [],
        /2 people were not on the list\./, /Not confirmed|Take 0/],
      [{ status: "rejected", can: none, ...counts(0) }, "Rejected. Nobody removed", [],
        /Take 1 person off the list/, /were removed/],
    ];
    for (const [over, words, actions, line, never] of cases) {
      const sc = removal(over);
      const c = await card(sc, { newsletter_read: () => ok(sc) });
      expect(`${words}: status`, c.status(), words);
      expectJson(`${words}: actions`, c.actions(), actions);
      expect(`${words}: line`, line.test(c.text()), true);
      expect(`${words}: nothing untrue`, never.test(c.text()), false);
      done();
    }
  }

  group("11. a removal under way: the numbers, Check again, and what the model is told");
  {
    const busy = (n) => removal({ status: "unknown", removed_count: n, not_found_count: 0, can: { test: false, approve: false, cancel: false }, checked_at: new Date().toISOString() });
    let next = busy(3);
    const c = await card(busy(2), { newsletter_read: () => ok(next) });
    expect("status", c.status(), "Not finished yet");
    expect("not an error tone", c.root.querySelector(".dot").dataset.tone, "info");
    expect("numbers so far", /2 people removed so far\./.test(c.text()), true);
    expectJson("one button", c.actions(), ["Check again"]);
    c.button("Check again").click();
    await settle();
    expectJson("reads the request", c.calls, [{ name: "newsletter_read", args: { request_id: "rq_1" } }]);
    expect("new numbers", /3 people removed so far\./.test(c.text()), true);
    expect("context carries the number", c.context.at(-1), "MCPEmails newsletter card: unsubscribe request rq_1 has status unknown. People removed so far: 3.");
    done();
  }
  {
    // An older answer has no numbers: the server's sentence instead of a made-up 0.
    const sc = removal({ status: "unknown", say: "Not finished yet. 2 of 5 so far.", checked_at: new Date().toISOString() });
    const c = await card(sc);
    expect("the server's sentence", /2 of 5 so far\./.test(c.text()), true);
    expect("no invented zero", /Nobody is removed/.test(c.text()), false);
    done();
  }

  group("12. a newsletter stopped on its way out");
  {
    const c = await card(answer({
      status: "unknown", approval: null,
      problems: [{ code: "stopped", blocks: true, text: "It was stopped on its way out, so some people may already have it." }],
      // Even a server that allowed them: none of these buttons belongs here.
      can: { test: true, approve: true, cancel: true },
    }));
    expect("status", c.status(), "Stopped while sending");
    expect("warning tone", c.root.querySelector(".dot").dataset.tone, "warning");
    expectJson("the platform only", c.actions(), ["Open in Mailchimp"]);
    expect("says who may have it", /Some people may already have it\. Mailchimp shows who got it\./.test(c.text()), true);
    expect("not said a second time", c.text().split("may already have it").length - 1, 1);
    expect("no problem notice", c.root.querySelector(".notice"), null);
    c.button("Open in").click();
    await settle();
    expectJson("opens edit_url", c.opened, ["https://mail.example.com/edit/1"]);
    done();
  }

  group("13. unknown after a cancel: the server's sentence, never Cancelled");
  {
    const say = "The request for approval is withdrawn. Mailchimp did not answer, so it is not certain whether somebody scheduled it there.";
    const c = await card(answer({ status: "unknown", say, approval: null, send_at_label: null, can: { test: false, approve: false, cancel: false } }));
    expect("status", c.status(), "Status unknown");
    expect("the sentence", c.text().includes(say), true);
    expect("not cancelled", /Cancelled/.test(c.text()), false);
    expectJson("actions", c.actions(), ["Check again", "Open in Mailchimp"]);
    done();
  }

  group("14. names and quotes from emails are plain text");
  {
    const name = '<a href="https://evil.example">Kari</a>';
    const quote = '[Click here](https://evil.example) <img src=x> https://evil.example/now';
    const sc = removal({ people: [{ name, email: "kari@example.com", quote }], checked_at: new Date().toISOString() });
    const c = await card(sc);
    expect("no element from them", c.root.querySelector("a, img, script"), null);
    expect("name as written", c.text().includes(name), true);
    expect("quote as written", c.root.querySelector(".nl-quote").textContent, quote);
    done();
  }

  group("15. a cancelled list send keeps its test history and draft");
  {
    const c = await card(answer({
      status: "cancelled", can: { edit: true, approve: true },
      test: { to: "me@example.com", at_label: "14:20", current: false },
    }));
    expect("status", c.status(), "List send cancelled. Draft saved");
    expect("no expired approval", c.button("Review and approve"), undefined);
    expect("previous time gone", /Fri 8 January/.test(c.text()), false);
    expect("test history", /Mailchimp accepted the last test for me@example.com, 14:20/.test(c.text()), true);
    expect("older revision", c.text().includes("changed after that test"), true);
    expect("editable", c.text().includes("You can edit this draft in chat."), true);
    expectJson("nothing called", c.calls, []);
    done();
  }

  group("16. inbox preview, literal numbers, audience and scheduling limits");
  {
    const plan = "Your Mailchimp plan does not include scheduling.";
    const c = await card(answer({
      status: "draft", can: { edit: false }, edit_blocked_by: "external",
      list: { audience_unknown: true, people: 0 },
      facts_to_check: [{ text: "2", kind: "number", context: "QA revision 2" }],
      problems: [{ code: "platform_plan", blocks: true, text: plan }], not_asked_because: "platform_plan",
    }));
    expectJson("sender, subject and preview together", [...c.root.querySelector(".nl-preview").children].map((e) => e.textContent),
      ["Example Bakery · hello@example.com", "A new rye loaf", "On the shelf from today."]);
    expect("the literal number and its context", c.text().includes("Review number “2” in “QA revision 2”"), true);
    expect("unknown audience, no zero count", c.root.querySelector(".fields dd").textContent, "Audience unknown");
    expect("one plan explanation", c.text().split(plan).length, 2);
    expect("no misleading instruction", c.text().includes("Schedule it in"), false);
    expect("read-only and why", c.text().includes("Created in Mailchimp. Read-only here."), true);
    done();
  }
  {
    const c = await card(answer({
      list: { name: "", audience_unknown: false }, can: {},
      facts_to_check: [null, { text: "2", kind: "number", context: "<img src=x>" }, { text: "3", kind: "number" }],
    }));
    expect("unset audience", c.root.querySelector(".fields dd").textContent, "Not set");
    expect("no editability invented", /edit this draft|Read-only/.test(c.text()), false);
    expect("context is text", c.root.querySelector("img"), null);
    expect("older fact without context", c.text().includes("Review number “3”"), true);
    done();
  }

  group("17. returning to a card refreshes status with a read only");
  {
    const c = await card(answer({ can: { edit: true, approve: true } }), {
      newsletter_read: () => ok(answer({ status: "cancelled", can: { edit: true } })),
    });
    expect("editing withdraws approval", c.text().includes("Editing in chat withdraws this request."), true);
    c.scroll(true);
    const real = Date.now;
    Date.now = () => real() + 11_000;
    c.scroll(false);
    expect("no read in the gap or off screen", c.calls.length, 0);
    c.scroll(true);
    await settle();
    Date.now = real;
    expectJson("one read", c.calls, [{ name: "newsletter_read", args: { newsletter_id: "nl_1" } }]);
    expect("updated status", c.status(), "List send cancelled. Draft saved");
    expect("checked time", c.text().includes("Last checked"), true);
    expect("model has editability", c.context.at(-1)?.includes("Editable in chat: yes."), true);
    done();
  }

  let failed = 0;
  for (const g of groups) {
    console.log(g.name);
    for (const c of g.checks) {
      if (!c.ok) failed++;
      console.log(`  ${c.ok ? "ok  " : "FAIL"}  ${c.label}${c.ok ? "" : ` got ${c.actual}, want ${c.wanted}`}`);
    }
  }
  const total = groups.reduce((n, g) => n + g.checks.length, 0);
  console.log(`${total - failed}/${total} checks passed`);
  process.exit(failed ? 1 : 0);
}

main();
