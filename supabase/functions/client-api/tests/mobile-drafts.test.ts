// The phone's Drafts tab (../mobile-drafts.ts), over the real tool layer, a
// fake Gmail / Graph / IMAP and tables that remember. Every name is invented.

import { assert, assertEquals } from "jsr:@std/assert@1";
import { createApp } from "../app.ts";
import { JwtVerifier, type Membership, WorkspaceGate } from "../auth.ts";
import { splitDraft } from "../draft-split.ts";
import { ImapPool, type PoolableClient } from "../imap-pool.ts";
import { DEFAULT_LIMITS, RateLimiter } from "../rate-limit.ts";
import { refused } from "../send-refusal.ts";
import type { InboxScope } from "../visibility.ts";
import { fakeStore, JWT_SECRET, membership, OTHER_USER_ID, request, SECOND_INBOX_ID, SUPABASE_URL, USER_ID } from "./helpers.ts";
import { decryptStoredToken } from "../../mcp-server/storage-crypto.ts";
import { FakeDialPool, harness, imapInbox, imapServer, INBOX_ID, mcp, WORKSPACE } from "./real-seam.ts";

const KEY = "service-key-invented";
type Row = Record<string, unknown>;
// deno-lint-ignore no-explicit-any
type Any = any;

// ── tables that remember ────────────────────────────────────────────────────

class Tables {
  rows: Record<string, Row[]> = { draft_lineage: [], send_approvals: [], outbound_idempotency: [], draft_events: [], scheduled_sends: [] };
  /** Tables that answer with an error, as a database hiccup does. */
  broken = new Set<string>();

  line(inbox: string, draft: string, writtenAt: string, extra: Row = {}) {
    const n = String(this.rows.draft_lineage.length + 1).padStart(12, "0");
    this.rows.draft_lineage.push({
      id: `aaaaaaaa-0000-4000-8000-${n}`, workspace_id: WORKSPACE, inbox_id: inbox, line_id: `line-${n}`, draft_id: draft,
      revision: 1, written_by: "agent", written_at: writtenAt, closed_at: null, closed_reason: null, ...extra,
    });
  }

  answer = ({ method, target, query, body, one }: harness.DbRequest): Response | null => {
    if (target === "rpc/draft_lineage_record") {
      const p = body as Row;
      const line = this.rows.draft_lineage.filter((r) => r.line_id === p.p_line_id);
      const revision = Math.max(0, ...line.map((r) => r.revision as number)) + 1;
      this.rows.draft_lineage = this.rows.draft_lineage.filter((r) => r.draft_id !== p.p_draft_id);
      this.line(p.p_inbox_id as string, p.p_draft_id as string, p.p_written_at as string, {
        line_id: p.p_line_id, revision, written_by: p.p_written_by,
      });
      return harness.json([{ recorded_line_id: p.p_line_id, recorded_revision: revision, contended: false }]);
    }
    if (this.broken.has(target)) return harness.json({ code: "57014", message: "canceling statement" }, 500);
    if (!Object.hasOwn(this.rows, target)) return null;
    const params = new URLSearchParams(query);
    const same = (a: unknown, b: string) => String(a) === b;
    const test = (row: Row) =>
      [...params].every(([column, value]) => {
        if (["select", "order", "limit", "offset", "columns"].includes(column)) return true;
        if (column === "or") {
          if (value === "(error_detail.is.null,error_detail.not.like.phone_draft*)") return !String(row.error_detail ?? "").startsWith("phone_draft");
          const m = /^\(written_at\.lt\."([^"]+)",and\(written_at\.eq\."([^"]+)",id\.lt\.([^)]+)\)\)$/.exec(value);
          if (!m) return true;
          return String(row.written_at) < m[1] || (row.written_at === m[2] && String(row.id) < m[3]);
        }
        // The workspace of the key behind a row. A key without a row here is the phone's own.
        if (column === "api_keys.workspace_id") {
          return same(this.rows.api_keys?.find((key) => key.id === row.api_key_id)?.workspace_id ?? WORKSPACE, value.slice(3));
        }
        const [op, ...rest] = value.split(".");
        const given = rest.join(".");
        if (column === "payload->>line") return same((row.payload as Row | undefined)?.line, given);
        if (op === "eq") return same(row[column], given);
        if (op === "neq") return !same(row[column], given);
        if (op === "is") return (row[column] ?? null) === null;
        if (op === "in") return given.slice(1, -1).split(",").map((v) => v.replaceAll('"', "")).includes(String(row[column]));
        if (op === "lt") return row[column] !== undefined && String(row[column]) < given;
        if (op === "gt") return row[column] === undefined || String(row[column]) > given;
        throw new Error(`unscripted filter ${column}=${value}`);
      });
    const reply = (rows: Row[]) => one ? harness.json(rows[0] ?? null) : harness.json(rows);
    if (method === "POST") {
      const row = { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...(target === "send_approvals" ? { status: "pending" } : {}), ...(body as Row) };
      if (target === "outbound_idempotency" &&
        this.rows[target].some((r) => r.key_digest === row["key_digest" as keyof typeof row])) {
        return harness.json({ code: "23505", message: "duplicate" }, 409);
      }
      if (target === "scheduled_sends" && this.rows[target].some((r) => r.id === row.id)) return harness.json({ code: "23505", message: "duplicate" }, 409);
      this.rows[target].push(row);
      return reply([row]);
    }
    if (method === "PATCH") {
      const hit = this.rows[target].filter(test);
      for (const row of hit) Object.assign(row, body);
      return reply(hit);
    }
    if (method === "DELETE") {
      this.rows[target] = this.rows[target].filter((r) => !test(r));
      return harness.json([]);
    }
    const found = this.rows[target].filter(test);
    const order = params.get("order") ?? "";
    if (order.includes("created_at")) found.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    else if (order.includes("revision")) found.sort((a, b) => (b.revision as number) - (a.revision as number));
    else if (order) found.sort((a, b) => String(b.written_at).localeCompare(String(a.written_at)) || String(b.id).localeCompare(String(a.id)));
    return reply(found.slice(0, Number(params.get("limit") ?? 1000)));
  };
}

// ── a Gmail with drafts ─────────────────────────────────────────────────────

class Gmail {
  drafts = new Map<string, { message: string; raw: string }>();
  sent: string[] = [];
  trashed: string[] = [];
  /** The error body of a refused drafts.send. */
  refusal: Row = { message: "Backend Error" };
  /** What drafts.send does: "ok", or a status, or "lost" (the send happens, the answer does not arrive). */
  sending: "ok" | "lost" | number = "ok";
  slow = 0;

  add(id: string, headers: Record<string, string>, body = "Hello there.", type = "text/plain; charset=UTF-8") {
    const all = { From: "owner@gmail-harness.example", ...headers };
    this.raw(id, [...Object.entries(all).map(([k, v]) => `${k}: ${v}`), "MIME-Version: 1.0", `Content-Type: ${type}`, "", body].join("\r\n"));
  }
  raw(id: string, raw: string) {
    this.drafts.set(id, { message: `m-${id}`, raw });
  }
  source(id: string) {
    return this.drafts.get(id)!.raw;
  }

  handle: harness.ProviderHandler = async (call) => {
    const url = new URL(call.url);
    const path = url.pathname.replace("/gmail/v1/users/me", "");
    const missing = () => harness.json({ error: { code: 404, message: "Not Found" } }, 404);
    if (path === "/drafts" && call.method === "GET") {
      return harness.json({ drafts: [...this.drafts].map(([id, d]) => ({ id, message: { id: d.message } })) });
    }
    if (path === "/drafts/send") {
      const id = (JSON.parse(call.body!) as { id: string }).id;
      const draft = this.drafts.get(id);
      if (!draft) return missing();
      if (this.slow) await new Promise((r) => setTimeout(r, this.slow));
      if (typeof this.sending === "number") return harness.json({ error: { code: this.sending, ...this.refusal } }, this.sending);
      this.sent.push(draft.raw);
      this.drafts.delete(id);
      if (this.sending === "lost") throw new TypeError("connection reset");
      return harness.json({ id: "sent-1", threadId: "t-1", labelIds: ["SENT"] });
    }
    const draft = /^\/drafts\/([^/]+)$/.exec(path)?.[1];
    if (draft && call.method === "PUT") {
      const raw = (JSON.parse(call.body!) as { message: { raw: string } }).message.raw;
      this.drafts.set(draft, { message: `m-${draft}-2`, raw: atob(raw.replace(/-/g, "+").replace(/_/g, "/")) });
      return harness.json({ id: draft, message: { id: `m-${draft}-2` } });
    }
    if (draft) {
      const own = this.drafts.get(draft);
      if (!own) return missing();
      const raw = btoa(own.raw).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
      return harness.json({ id: draft, message: { id: own.message, threadId: "t-1", raw, payload: { headers: this.headers(own.raw) } } });
    }
    const message = /^\/messages\/([^/]+)(\/trash)?$/.exec(path);
    if (message) {
      const own = [...this.drafts].find(([, d]) => d.message === message[1]);
      if (!own) return missing();
      if (message[2]) {
        this.trashed.push(own[0]);
        this.drafts.delete(own[0]);
        return harness.json({ id: message[1], labelIds: ["TRASH"] });
      }
      return harness.json({ id: message[1], snippet: own[1].raw.split("\r\n\r\n")[1], payload: { headers: this.headers(own[1].raw) } });
    }
    return harness.json({ error: { code: 404, message: `unscripted ${call.method} ${path}` } }, 404);
  };

  headers(raw: string) {
    return raw.split("\r\n\r\n")[0].split("\r\n").map((l) => ({ name: l.slice(0, l.indexOf(":")), value: l.slice(l.indexOf(":") + 1).trim() }));
  }
}

// ── the rig ─────────────────────────────────────────────────────────────────

interface Rig {
  role?: Membership["role"];
  scope?: InboxScope;
  pool?: FakeDialPool;
  memberships?: Membership[];
  tables: Tables;
}

function app(rig: Rig) {
  const store = fakeStore(rig.memberships ?? [membership({
    workspace_id: WORKSPACE, role: rig.role ?? "owner", web_client_enabled: false,
    ...(rig.scope ? { inbox_scope: rig.scope } : {}),
  })]);
  const handle = createApp({
    mcp, store,
    verifier: new JwtVerifier({ supabaseUrl: SUPABASE_URL, jwtSecret: JWT_SECRET }),
    gate: new WorkspaceGate(store),
    limiter: new RateLimiter(DEFAULT_LIMITS),
    pool: rig.pool ?? new ImapPool<PoolableClient>(),
    imapDial: rig.pool?.dial,
    env: () => undefined,
    log: () => {},
    isServer: (bearer) => Promise.resolve(bearer === KEY),
  });
  const call = async (op: string, args: Row = {}, options: { token?: string; user?: string } = {}): Promise<Any> => {
    const response = await handle(request("/mobile-drafts", {
      token: options.token ?? KEY, body: { op, user_id: options.user ?? USER_ID, workspace_id: WORKSPACE, args },
    }));
    // A file is answered with its bytes, everything else with JSON.
    if (response.headers.get("content-type") !== "application/json") {
      const names = ["content-type", "content-length", "cache-control", "x-content-type-options"];
      return { http: response.status, headers: names.map((name) => response.headers.get(name)), bytes: new Uint8Array(await response.arrayBuffer()) };
    }
    return { http: response.status, ...await response.json() };
  };
  return { call, handle };
}

type Call = ReturnType<typeof app>["call"];

async function run(rig: Omit<Rig, "tables"> & { tables?: Tables }, inboxes: Row[], handler: harness.ProviderHandler, body: (call: Call, tables: Tables) => Promise<void>) {
  const tables = rig.tables ?? new Tables();
  harness.setTablesForTests(tables.answer);
  try {
    return (await harness.runToolWithInboxes(inboxes, handler, () => body(app({ ...rig, tables }).call, tables))).world;
  } finally {
    harness.setTablesForTests(null);
  }
}

const at = (minute: number) => new Date(Date.UTC(2026, 11, 20, 12, minute)).toISOString();
const gmailBox = (extra: Row = {}) => harness.inboxRow("gmail", { visibility: "private", owner_user_id: USER_ID, ...extra });
const read = (call: Call, id: string, inbox = INBOX_ID) => call("read", { inbox_id: inbox, draft_id: id });

// ── who may call ────────────────────────────────────────────────────────────

Deno.test("drafts: only the service key opens the route, and only for a member", async () => {
  await run({}, [await gmailBox()], new Gmail().handle, async (call) => {
    assertEquals((await call("list", {}, { token: "somebody-else" })).http, 401);
    assertEquals((await call("list")).http, 200);
    assertEquals((await call("nope")).http, 400);
  });
  await run({ memberships: [] }, [await gmailBox()], new Gmail().handle, async (call) => {
    assertEquals((await call("list")).http, 403);
  });
});

Deno.test("drafts: a mailbox the person may not see answers like one that does not exist, for every operation", async () => {
  const gmail = new Gmail();
  gmail.add("d1", { To: "nora@example.com", Subject: "Private" });
  const tables = new Tables();
  tables.line(INBOX_ID, "d1", at(1));
  const world = await run({ tables, scope: { restricted: true, ids: [] } }, [await gmailBox({ owner_user_id: OTHER_USER_ID })], gmail.handle, async (call) => {
    assertEquals((await call("list")).drafts, []);
    assertEquals((await read(call, "d1")).status, "gone");
    const ref = { inbox_id: INBOX_ID, draft_id: "d1" };
    assertEquals((await call("send", { ...ref, version: "a".repeat(64) })).status, "gone");
    assertEquals((await call("save", { ...ref, version: "a", to: [], cc: [], bcc: [], subject: "x" })).status, "gone");
    assertEquals((await call("discard", { items: [{ ...ref, written_at: at(1) }] })).results[0].status, "gone");
  });
  assertEquals(world.calls.length, 0, "the mailbox was never contacted");
});

// ── the list ────────────────────────────────────────────────────────────────

Deno.test("drafts: lists what the assistant wrote and the mailbox still holds, newest first", async () => {
  const gmail = new Gmail();
  gmail.add("d1", { To: "nora@example.com", Subject: "First" });
  gmail.add("d2", { To: '"Jonas" <jonas@example.com>', Subject: "Second" }, "See you on Friday.");
  gmail.add("mine", { To: "nora@example.com", Subject: "The person's own" });
  gmail.add("held", { To: "nora@example.com", Subject: "Waiting for approval" });
  const tables = new Tables();
  tables.line(INBOX_ID, "d1", at(1));
  tables.line(INBOX_ID, "d2", at(2));
  tables.line(INBOX_ID, "sent-in-gmail", at(3));
  tables.line(INBOX_ID, "held", at(4));
  tables.line(INBOX_ID, "closed", at(5), { closed_at: at(6), closed_reason: "sent" });
  tables.rows.send_approvals.push({
    workspace_id: WORKSPACE, inbox_id: INBOX_ID, operation: "draft_send", status: "pending", expires_at: null,
    payload_encrypted: true, payload: { v: 1, data: await harness.encryptToken(JSON.stringify({ draft_id: "held" })) },
  });
  await run({ tables }, [await gmailBox()], gmail.handle, async (call) => {
    const { drafts, failed, cursor } = await call("list");
    assertEquals(drafts.map((d: Row) => d.id), ["d2", "d1"]);
    assertEquals([drafts[0].subject, drafts[0].to, drafts[0].preview], ["Second", ["jonas@example.com"], "See you on Friday."]);
    assertEquals([failed, cursor], [[], null]);
    assertEquals((await read(call, "mine")).status, "gone");
    assertEquals((await read(call, "held")).status, "held");
    assertEquals((await read(call, "closed")).status, "sent");
  });
});

Deno.test("drafts: a mailbox without any is not contacted", async () => {
  const world = await run({}, [await gmailBox()], new Gmail().handle, async (call) => {
    assertEquals(await call("list"), { http: 200, drafts: [], failed: [], cursor: null });
  });
  assertEquals(world.calls.length, 0);
});

Deno.test("drafts: pages through hundreds without a gap or a repeat, and reads one page at a time", async () => {
  const gmail = new Gmail();
  const tables = new Tables();
  for (let i = 0; i < 75; i++) {
    gmail.add(`d${i}`, { To: "nora@example.com", Subject: i === 3 ? "Invoice 1041" : `Draft ${i}` });
    // Several share a moment, as a batch the assistant wrote does.
    tables.line(INBOX_ID, `d${i}`, at(Math.floor(i / 10)));
  }
  await run({ tables }, [await gmailBox()], gmail.handle, async (call) => {
    const seen: string[] = [];
    let cursor: string | null = null;
    const sizes: number[] = [];
    do {
      const page = await call("list", { cursor });
      seen.push(...page.drafts.map((d: Row) => d.id));
      sizes.push(page.drafts.length);
      cursor = page.cursor;
    } while (cursor);
    assertEquals(sizes, [30, 30, 15]);
    assertEquals(new Set(seen).size, 75);
    const found = await call("list", { q: "invoice" });
    assertEquals([found.drafts.map((d: Row) => d.id), found.cursor], [["d3"], null]);
  }).then((world) => assert(world.maxInFlight <= 5, `at most five at a time, was ${world.maxInFlight}`));
});

Deno.test("drafts: one broken mailbox is named and the others still show", async () => {
  const gmail = new Gmail();
  gmail.add("d1", { To: "nora@example.com", Subject: "Works" });
  const tables = new Tables();
  tables.line(INBOX_ID, "d1", at(1));
  tables.line(SECOND_INBOX_ID, "AAMk1", at(2));
  const broken = await harness.inboxRow("outlook", { id: SECOND_INBOX_ID });
  await run({ tables }, [await gmailBox(), broken], (call) =>
    call.host === "graph.microsoft.com" ? harness.json({ error: { code: "ErrorInternal" } }, 500) : gmail.handle(call), async (call) => {
    const { drafts, failed } = await call("list");
    assertEquals(drafts.map((d: Row) => d.id), ["d1"]);
    assertEquals(failed, [{ inbox_id: SECOND_INBOX_ID, mailbox: "owner@outlook-harness.example", reason: "unavailable" }]);
  });
  await run({ tables }, [await gmailBox(), { ...broken, status: "error" }], gmail.handle, async (call) => {
    assertEquals((await call("list")).failed[0].reason, "reconnect");
    assertEquals((await read(call, "AAMk1", SECOND_INBOX_ID)), { http: 200, status: "failed", reason: "reconnect" });
  });
});

Deno.test("drafts: Outlook lists from the Drafts folder in one request", async () => {
  const tables = new Tables();
  tables.line(INBOX_ID, "AAMk1", at(1));
  tables.line(INBOX_ID, "AAMk-gone", at(2));
  const world = await run({ tables }, [await harness.inboxRow("outlook", { visibility: "private", owner_user_id: USER_ID })], () =>
    harness.json({ value: [
      { id: "AAMk1", subject: "Plan", toRecipients: [{ emailAddress: { address: "nora@example.com" } }], bodyPreview: "Hi Nora" },
      { id: "own", subject: "Mine", toRecipients: [], bodyPreview: "" },
    ] }), async (call) => {
    const { drafts } = await call("list");
    assertEquals(drafts.map((d: Row) => [d.id, d.subject, d.to, d.preview]), [["AAMk1", "Plan", ["nora@example.com"], "Hi Nora"]]);
  });
  assertEquals(world.calls.length, 1);
});

function imapDraft(uid: number, subject: string, messageId: string, date = "Sun, 20 Dec 2026 12:00:00 +0000") {
  return {
    uid, flags: ["\\Draft", "\\Seen"],
    raw: [`Date: ${date}`, "From: <owner@example.com>", "To: <nora@example.com>", `Subject: ${subject}`,
      `Message-ID: <${messageId}>`, "Content-Type: text/plain; charset=utf-8", "", "Hello Nora."].join("\r\n"),
  };
}

Deno.test("drafts: IMAP shows what still exists, skips a reused number, and discards into Trash", async () => {
  const boxes = [
    { name: "INBOX", messages: [] },
    { name: "Drafts", attrs: ["\\Drafts"], messages: [
      imapDraft(4, "Ours", "one@mcpemails.com"),
      imapDraft(5, "Somebody's own", "x@example.com", "Mon, 02 Mar 2026 09:00:00 +0000"),
    ] },
    { name: "Trash", attrs: ["\\Trash"], messages: [] as { uid: number }[] },
  ];
  const pool = new FakeDialPool(imapServer(boxes as Any));
  const tables = new Tables();
  tables.line(INBOX_ID, "Drafts:3", at(1));
  tables.line(INBOX_ID, "Drafts:4", at(2));
  tables.line(INBOX_ID, "Drafts:5", at(3));
  tables.line(INBOX_ID, "Old folder:9", at(4));
  const inbox = await imapInbox({ visibility: "private", owner_user_id: USER_ID });
  await run({ tables, pool }, [inbox], () => harness.json({}, 404), async (call) => {
    const { drafts, failed } = await call("list");
    assertEquals(failed, []);
    assertEquals(drafts.map((d: Row) => [d.id, d.subject, d.to, d.preview]), [["Drafts:4", "Ours", ["nora@example.com"], "Hello Nora."]]);
    const { results } = await call("discard", { items: [
      { inbox_id: INBOX_ID, draft_id: "Drafts:4", written_at: at(2) },
      { inbox_id: INBOX_ID, draft_id: "Drafts:3", written_at: at(1) },
    ] });
    assertEquals(results.map((r: Row) => r.status), ["discarded", "gone"]);
    assertEquals(boxes[2].messages.length, 1, "it is in Trash, not deleted");
    assertEquals((await call("list")).drafts, []);
  });
  await pool.closeAll();
});

// ── the first page, read ahead of a tap ─────────────────────────────────────

const items = (ids: string[], inbox = INBOX_ID) => ({ items: ids.map((id) => ({ inbox_id: inbox, draft_id: id })) });

Deno.test("drafts: IMAP reads the whole page over one connection, as a read of each would show it", async () => {
  const uids = Array.from({ length: 30 }, (_, n) => n + 1);
  const setup = async () => {
    const pool = new FakeDialPool(imapServer([{ name: "Drafts", attrs: ["\\Drafts"], messages: uids.map((uid) => imapDraft(uid, `Draft ${uid}`, `${uid}@mcpemails.com`)) }] as Any));
    const tables = new Tables();
    for (const uid of uids) tables.line(INBOX_ID, `Drafts:${uid}`, at(uid));
    return { pool, tables, box: [await imapInbox({ visibility: "private", owner_user_id: USER_ID })] };
  };
  const ids = uids.map((uid) => `Drafts:${uid}`);
  let ahead: Row[] = [];
  const page = await setup();
  const world = await run(page, page.box, () => harness.json({}, 404), async (call) => {
    ahead = (await call("open", items(ids))).drafts;
  });
  assertEquals(ahead.map((d) => d.id), ids);
  assertEquals(page.pool.servers.length, 1, "one connection");
  assert(world.db.length <= 12, `the database is asked about all at once, was ${world.db.length}`);
  await page.pool.closeAll();
  const alone = await setup();
  await run(alone, alone.box, () => harness.json({}, 404), async (call) => {
    for (const at of [0, 17]) assertEquals((await read(call, ids[at])).draft, ahead[at]);
  });
  await alone.pool.closeAll();
});

Deno.test("drafts: reading ahead leaves out every draft that has something special about it", async () => {
  const gmail = new Gmail();
  const tables = new Tables();
  const ids = ["plain", "mine", "held", "closed", "missing", "large", "sending"];
  for (const id of ids) if (id !== "missing") gmail.add(id, { To: "nora@example.com", Subject: id }, id === "large" ? "x".repeat(600 * 1024) : "Hello.");
  for (const id of ids) if (id !== "mine") tables.line(INBOX_ID, id, at(1), id === "closed" ? { closed_at: at(2), closed_reason: "deleted" } : {});
  tables.rows.send_approvals.push({
    workspace_id: WORKSPACE, inbox_id: INBOX_ID, operation: "draft_send", status: "pending", expires_at: null,
    payload_encrypted: true, payload: { v: 1, data: await harness.encryptToken(JSON.stringify({ draft_id: "held" })) },
  });
  await run({ tables }, [await gmailBox()], gmail.handle, async (call) => {
    gmail.sending = "lost";
    const { version } = (await read(call, "sending")).draft;
    assertEquals((await call("send", { inbox_id: INBOX_ID, draft_id: "sending", version })).status, "uncertain");
    await settled();
    gmail.add("sending", { To: "nora@example.com", Subject: "sending" });
    const { drafts } = await call("open", items(ids));
    assertEquals(drafts.map((d: Row) => d.id), ["plain"]);
    assertEquals(drafts[0], (await read(call, "plain")).draft);
    // The one that was too large to read ahead opens on its own.
    assertEquals((await read(call, "large")).draft.text.length, 600 * 1024);
    assertEquals((await call("open", { items: [] })).http, 400);
    assertEquals((await call("open", items(Array.from({ length: 31 }, (_, n) => `d${n}`)))).http, 400);
  });
  // Nobody hears of a mailbox they may not see, and it is not contacted.
  const world = await run({ tables, scope: { restricted: true, ids: [] } }, [await gmailBox({ owner_user_id: OTHER_USER_ID })], gmail.handle, async (call) => {
    assertEquals((await call("open", items(["plain"]))).drafts, []);
  });
  assertEquals(world.calls.length, 0);
});

Deno.test("drafts: reading ahead takes a few drafts at a time on Outlook, and one broken mailbox costs the others nothing", async () => {
  const gmail = new Gmail();
  gmail.add("d1", { To: "nora@example.com", Subject: "Works" });
  const tables = new Tables();
  tables.line(INBOX_ID, "d1", at(1));
  const own = Array.from({ length: 12 }, (_, n) => `AAMk${n}`);
  for (const id of own) tables.line(SECOND_INBOX_ID, id, at(2));
  const both = { items: [...items(["d1"]).items, ...items(own, SECOND_INBOX_ID).items] };
  const outlook = await harness.inboxRow("outlook", { id: SECOND_INBOX_ID, visibility: "private", owner_user_id: USER_ID });
  let broken = false;
  const world = await run({ tables }, [await gmailBox(), outlook], async (request) => {
    if (request.host !== "graph.microsoft.com") return gmail.handle(request);
    await new Promise((r) => setTimeout(r, 2));
    return broken ? harness.json({ error: { code: "InvalidAuthenticationToken" } }, 401)
      : harness.json({ isDraft: true, subject: "Plan", body: { contentType: "text", content: "Hi" }, toRecipients: [], ccRecipients: [], bccRecipients: [] });
  }, async (call) => {
    assertEquals((await call("open", both)).drafts.length, 13);
    broken = true;
    assertEquals((await call("open", both)).drafts.map((d: Row) => d.id), ["d1"]);
  });
  assert(world.maxInFlight <= 5, `four of Outlook and one of Gmail, was ${world.maxInFlight}`);
});

// ── its files ───────────────────────────────────────────────────────────────

const PICTURE = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 255, 128);
const PLAN = new TextEncoder().encode("%PDF-1.7 plan");
const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const FILES = ["logo.png", "plan.pdf", "plan.pdf", "invoice\u202Efdp.exe"];

/** A saved email with a picture its text shows, two files of one name, and a name that hides its ending. */
function withFiles(uid = 4) {
  const part = (type: string, name: string, bytes: Uint8Array, more: string[] = ['Content-Disposition: attachment; filename="' + name + '"']) =>
    ["--m", `Content-Type: ${type}`, "Content-Transfer-Encoding: base64", ...more, "", base64(bytes)];
  return { uid, flags: ["\\Draft"], raw: ["Date: Sun, 20 Dec 2026 12:00:00 +0000", "From: owner@example.com", "To: nora@example.com", "Subject: Files",
    "Message-ID: <files@mcpemails.com>", "MIME-Version: 1.0", 'Content-Type: multipart/mixed; boundary="m"', "",
    "--m", "Content-Type: text/html; charset=utf-8", "", '<p>See <img src="cid:logo"></p>',
    ...part("image/png", "logo.png", PICTURE, ["Content-ID: <logo>", 'Content-Disposition: inline; filename="logo.png"']),
    ...part("application/pdf", "plan.pdf", PLAN), ...part("application/pdf", "plan.pdf", PICTURE),
    ...part("application/octet-stream", "x", PLAN, ["Content-Disposition: attachment; filename*=UTF-8''" + encodeURIComponent(FILES[3])]),
    "--m--", ""].join("\r\n") };
}

Deno.test("drafts: a file opens as the bytes it has in the version on screen, on IMAP, Gmail and Outlook", async () => {
  const gmail = new Gmail();
  gmail.raw("d1", withFiles().raw);
  const pool = new FakeDialPool(imapServer([{ name: "Drafts", attrs: ["\\Drafts"], messages: [withFiles()] }] as Any));
  const graph: harness.ProviderHandler = (c) => {
    const { pathname, search } = new URL(c.url);
    const stored = [["a1", "plan.pdf", PLAN], ["a2", "logo.png", PICTURE], ["a3", "Earlier email", PLAN]] as const;
    if (pathname.endsWith("/$value")) return new Response(stored.find(([id]) => pathname.includes(`/${id}/`))![2]);
    if (pathname.endsWith("/attachments")) {
      return harness.json({ value: stored.map(([id, name, bytes]) => ({ id, name, size: bytes.length, contentType: "application/pdf",
        "@odata.type": name.includes(".") ? "#microsoft.graph.fileAttachment" : "#microsoft.graph.itemAttachment",
        ...(search ? {} : { contentBytes: base64(bytes) }) })) });
    }
    return harness.json({ id: "AAMk1", isDraft: true, hasAttachments: true, subject: "Files", body: { contentType: "text", content: "Hi" },
      toRecipients: [], ccRecipients: [], bccRecipients: [], replyTo: [] });
  };
  const own = { visibility: "private", owner_user_id: USER_ID };
  const shownNames = [FILES[0], FILES[1], FILES[2], "invoicefdp.exe"];
  for (const [id, box, handler, names, contents] of [
    ["d1", await gmailBox(), gmail.handle, shownNames, [PICTURE, PLAN, PICTURE, PLAN]],
    ["Drafts:4", await imapInbox(own), () => harness.json({}, 404), shownNames, [PICTURE, PLAN, PICTURE, PLAN]],
    ["AAMk1", await harness.inboxRow("outlook", own), graph, ["plan.pdf", "logo.png", "Earlier email"], [PLAN, PICTURE, PLAN]],
  ] as [string, Row, harness.ProviderHandler, string[], Uint8Array[]][]) {
    const tables = new Tables();
    tables.line(INBOX_ID, id, at(1));
    await run({ tables, pool }, [box], handler, async (call) => {
      const { draft } = await read(call, id);
      assertEquals(draft.attachments, names.map((name, n) => ({ name, size: contents[n].length })), id);
      const file = (more: Row) => call("file", { inbox_id: INBOX_ID, draft_id: id, version: draft.version, ...more });
      for (const [position, name] of names.entries()) {
        assertEquals(await file({ position, name }), { http: 200, bytes: contents[position],
          headers: ["application/octet-stream", String(contents[position].length), "no-store", "nosniff"] }, `${id} ${name}`);
      }
      // Never another file than the one that was tapped.
      for (const wrong of [{ position: names.length, name: names[0] }, { position: 0, name: names[1] }, { position: 1, name: "other.pdf" }]) {
        assertEquals(await file(wrong), { http: 200, status: "changed" });
      }
      assertEquals(await file({ position: 0, name: names[0], version: "0".repeat(64) }), { http: 200, status: "changed" });
      for (const position of [-1, 0.5, "0", null]) assertEquals((await file({ position, name: names[0] })).http, 400);
      assertEquals((await file({ position: 0 })).http, 400);
    });
  }
  await pool.closeAll();
});

Deno.test("drafts: a file is only read from a draft the person may read, and that is still there as they saw it", async () => {
  const gmail = new Gmail();
  for (const id of ["d1", "mine", "held"]) gmail.raw(id, withFiles().raw);
  const tables = new Tables();
  tables.line(INBOX_ID, "d1", at(1));
  tables.line(INBOX_ID, "held", at(2));
  tables.line(INBOX_ID, "closed", at(3), { closed_at: at(4), closed_reason: "sent" });
  tables.rows.send_approvals.push({
    workspace_id: WORKSPACE, inbox_id: INBOX_ID, operation: "draft_send", status: "pending", expires_at: null,
    payload_encrypted: true, payload: { v: 1, data: await harness.encryptToken(JSON.stringify({ draft_id: "held" })) },
  });
  let version = "";
  const file = (call: Call, id: string) => call("file", { inbox_id: INBOX_ID, draft_id: id, version, position: 1, name: "plan.pdf" });
  await run({ tables, role: "viewer" }, [await gmailBox()], gmail.handle, async (call) => {
    version = (await read(call, "d1")).draft.version;
    assertEquals((await file(call, "d1")).bytes, PLAN, "a viewer may read, so also this");
    // The person's own draft, one that waits for approval, one that was sent.
    assertEquals([(await file(call, "mine")).status, (await file(call, "held")).status, (await file(call, "closed")).status], ["gone", "held", "sent"]);
    gmail.raw("d1", withFiles().raw.replace("plan.pdf", "plan2.pdf"));
    assertEquals((await file(call, "d1")).status, "changed");
    gmail.drafts.delete("d1");
    assertEquals((await file(call, "d1")).status, "gone");
  });
  gmail.raw("d1", withFiles().raw);
  const hidden = await run({ tables, scope: { restricted: true, ids: [] } }, [await gmailBox({ owner_user_id: OTHER_USER_ID })], gmail.handle, async (call) => {
    assertEquals((await file(call, "d1")).status, "gone");
  });
  assertEquals(hidden.calls.length, 0, "the mailbox was never contacted");
  await run({ tables, memberships: [] }, [await gmailBox()], gmail.handle, async (call) => {
    assertEquals((await file(call, "d1")).http, 403);
  });
});

Deno.test("drafts: a file that is too large, or only a link to the cloud, is not downloaded", async () => {
  const tables = new Tables();
  tables.line(INBOX_ID, "AAMk1", at(1));
  const world = await run({ tables }, [await harness.inboxRow("outlook", { visibility: "private", owner_user_id: USER_ID })], (c) =>
    new URL(c.url).pathname.endsWith("/attachments")
      ? harness.json({ value: [{ id: "a1", name: "film.mov", size: 26 * 1024 * 1024 }, { id: "a2", name: "Shared", size: 10, "@odata.type": "#microsoft.graph.referenceAttachment" }] })
      : harness.json({ id: "AAMk1", isDraft: true, hasAttachments: true, subject: "Files", body: { contentType: "text", content: "Hi" },
        toRecipients: [], ccRecipients: [], bccRecipients: [], replyTo: [] }), async (call) => {
    const { draft } = await read(call, "AAMk1");
    const file = (position: number, name: string) => call("file", { inbox_id: INBOX_ID, draft_id: "AAMk1", version: draft.version, position, name });
    assertEquals([await file(0, "film.mov"), await file(1, "Shared")], [{ http: 200, status: "too_large" }, { http: 200, status: "unavailable" }]);
  });
  assertEquals(world.calls.filter((c) => c.url.includes("$value")), []);
});

// ── sending ─────────────────────────────────────────────────────────────────

async function sending(body: (call: Call, gmail: Gmail, tables: Tables) => Promise<void>, rig: Omit<Rig, "tables"> = {}, box: Row = {}, source: Row = {}) {
  const gmail = new Gmail();
  gmail.add("d1", { To: "nora@example.com", Cc: "jonas@example.com", Bcc: "eva@example.com", Subject: "Plan", ...source as Record<string, string> });
  const tables = new Tables();
  tables.line(INBOX_ID, "d1", at(1));
  await run({ ...rig, tables }, [await gmailBox(box)], gmail.handle, (call) => body(call, gmail, tables));
}
const REF = { inbox_id: INBOX_ID, draft_id: "d1" };
const SEEN = { ...REF, written_at: at(1) };
/** The ledger is settled behind the answer. */
const settled = () => new Promise((r) => setTimeout(r, 30));

Deno.test("drafts: a send delivers the version on screen, once, however often it is asked for", async () => {
  await sending(async (call, gmail) => {
    const { draft } = await read(call, "d1");
    assertEquals([draft.from, draft.to, draft.cc, draft.bcc], ["owner@gmail-harness.example", ["nora@example.com"], ["jonas@example.com"], ["eva@example.com"]]);
    assertEquals([draft.can_send, draft.held], [true, false]);
    gmail.slow = 60;
    const send = () => call("send", { ...REF, version: draft.version });
    const both = await Promise.all([send(), send()]);
    assertEquals(gmail.sent.length, 1);
    assert(both.some((r) => r.status === "sent"));
    assert(both.every((r) => ["sent", "uncertain"].includes(r.status)), JSON.stringify(both));
    assertEquals((await send()).status, "sent");
    assertEquals(gmail.sent.length, 1);
  });
});

Deno.test("drafts: a draft changed since it was shown is not sent", async () => {
  await sending(async (call, gmail) => {
    const { draft } = await read(call, "d1");
    gmail.add("d1", { To: "nora@example.com", Bcc: "stranger@example.com", Subject: "Plan" });
    assertEquals((await call("send", { ...REF, version: draft.version })).status, "changed");
    assertEquals(gmail.sent.length, 0);
    const again = await read(call, "d1");
    assertEquals((await call("send", { ...REF, version: again.draft.version })).status, "sent");
  });
});

Deno.test("drafts: a send with a lost answer is uncertain, and the same version is never sent again", async () => {
  await sending(async (call, gmail) => {
    const { draft } = await read(call, "d1");
    const raw = gmail.source("d1");
    gmail.sending = "lost";
    assertEquals((await call("send", { ...REF, version: draft.version })).status, "uncertain");
    // Even where the provider still shows the draft.
    gmail.raw("d1", raw);
    gmail.sending = "ok";
    assertEquals((await call("send", { ...REF, version: draft.version })).status, "uncertain");
    assertEquals(gmail.sent.length, 1);
  });
});

Deno.test("drafts: a send that certainly failed can be tried again", async () => {
  await sending(async (call, gmail) => {
    const { draft } = await read(call, "d1");
    gmail.sending = 401;
    assertEquals(await call("send", { ...REF, version: draft.version }), { http: 200, ...refused("reconnect") });
    gmail.sending = "ok";
    assertEquals((await call("send", { ...REF, version: draft.version })).status, "sent");
    assertEquals(gmail.sent.length, 1);
  });
});

Deno.test("drafts: a mailbox that holds sends: its approver sends, anyone else asks", async () => {
  const company = { visibility: "company", owner_user_id: null, send_approval_required: true };
  await sending(async (call, gmail) => {
    const { draft } = await read(call, "d1");
    assertEquals(draft.held, false);
    assertEquals((await call("send", { ...REF, version: draft.version })).status, "sent");
    assertEquals(gmail.sent.length, 1);
  }, { role: "admin" }, company);
  await sending(async (call, gmail, tables) => {
    const { draft } = await read(call, "d1");
    assertEquals([draft.can_send, draft.held], [true, true]);
    assertEquals((await call("send", { ...REF, version: draft.version })).status, "held");
    assertEquals(gmail.sent.length, 0);
    assertEquals(tables.rows.send_approvals.length, 1);
    assertEquals((await call("send", { ...REF, version: draft.version })).status, "held");
    assertEquals(tables.rows.send_approvals.length, 1);
    assertEquals((await call("discard", { items: [SEEN] })).results[0].status, "held");
  }, { role: "member" }, company);
});

Deno.test("drafts: a viewer reads; a person who can only read the mailbox may edit and discard but not send", async () => {
  await sending(async (call, gmail) => {
    const { draft } = await read(call, "d1");
    assertEquals([draft.can_send, draft.can_edit, draft.can_discard, draft.edit], [false, false, false, null]);
    const change = { ...REF, version: draft.version, to: draft.to, cc: [], bcc: [], subject: "No" };
    assertEquals((await call("send", { ...REF, version: draft.version })).reason, "role");
    assertEquals((await call("save", change)).reason, "role");
    assertEquals((await call("discard", { items: [SEEN] })).results[0].status, "refused");
    assertEquals([gmail.sent.length, gmail.trashed.length], [0, 0]);
  }, { role: "viewer" });
  await sending(async (call, gmail) => {
    const { draft } = await read(call, "d1");
    assertEquals([draft.can_send, draft.can_edit, draft.can_discard], [false, true, true]);
    assertEquals((await call("send", { ...REF, version: draft.version })).reason, "mailbox");
    assertEquals((await call("discard", { items: [SEEN] })).results[0].status, "discarded");
    assertEquals([gmail.sent.length, gmail.trashed], [0, ["d1"]]);
  }, { role: "member", scope: { restricted: false, send: [] } });
});

Deno.test("drafts: a draft with nobody to send to is refused", async () => {
  await sending(async (call, gmail) => {
    gmail.add("d1", { Subject: "Nobody yet" });
    const { draft } = await read(call, "d1");
    assertEquals(await call("send", { ...REF, version: draft.version }), { http: 200, ...refused("recipients") });
  });
});

Deno.test("drafts: after a certain failure and then a lost answer, no expiry of an older row lets a second copy out", async () => {
  await sending(async (call, gmail, tables) => {
    const { draft } = await read(call, "d1");
    const raw = gmail.source("d1");
    const send = () => call("send", { ...REF, version: draft.version });
    assertEquals(draft.unconfirmed, false);
    gmail.sending = 401;
    assertEquals((await send()).reason, "reconnect");
    await settled();
    assertEquals((await read(call, "d1")).draft.unconfirmed, false, "it certainly was not sent");
    const first = tables.rows.outbound_idempotency[0];
    gmail.sending = "lost";
    assertEquals((await send()).status, "uncertain");
    await settled();
    gmail.raw("d1", raw);
    gmail.sending = "ok";
    first.expires_at = "2020-01-01T00:00:00Z";
    const rows = tables.rows.outbound_idempotency;
    assertEquals(rows.map((r) => r.status), ["unknown"], "one row per version");
    assertEquals((await send()).status, "uncertain");
    // Another phone, or this one after a restart, learns it by opening the draft.
    assertEquals((await read(call, "d1")).draft.unconfirmed, true);
    rows[0].status = "processing";
    assertEquals([(await send()).status, (await read(call, "d1")).draft.unconfirmed], ["uncertain", true]);
    rows[0].status = "succeeded";
    assertEquals([(await send()).status, (await read(call, "d1")).status], ["sent", "sent"]);
    assertEquals(gmail.sent.length, 1);
    // Only its own 24 hours end it.
    rows[0].status = "unknown";
    rows[0].expires_at = "2020-01-01T00:00:00Z";
    assertEquals((await read(call, "d1")).draft.unconfirmed, false);
    assertEquals((await send()).status, "sent");
  });
});

Deno.test("drafts: Send anyway is the same send, before and after a certain failure, and after a lost answer", async () => {
  for (const [first, second] of [[{}, { send_anyway: true }], [{ send_anyway: true }, {}]]) {
    await sending(async (call, gmail, tables) => {
      const { draft } = await read(call, "d1");
      const raw = gmail.source("d1");
      gmail.sending = 401;
      assertEquals((await call("send", { ...REF, version: draft.version, ...first })).reason, "reconnect");
      await settled();
      gmail.sending = "lost";
      assertEquals((await call("send", { ...REF, version: draft.version, ...second })).status, "uncertain");
      await settled();
      assertEquals(tables.rows.outbound_idempotency.length, 1);
      gmail.raw("d1", raw);
      gmail.sending = "ok";
      assertEquals((await call("send", { ...REF, version: draft.version, ...first })).status, "uncertain");
      assertEquals(gmail.sent.length, 1);
    });
  }
});

Deno.test("drafts: after a lost answer a person can confirm one more send, and its repeats send nothing", async () => {
  await sending(async (call, gmail, tables) => {
    const { draft } = await read(call, "d1");
    assertEquals([draft.unconfirmed, draft.again], [false, null]);
    const raw = gmail.source("d1");
    const send = (more: Row = {}) => call("send", { ...REF, version: draft.version, ...more });
    gmail.sending = "lost";
    assertEquals((await send()).status, "uncertain");
    await settled();
    gmail.raw("d1", raw);
    const { again } = (await read(call, "d1")).draft;
    assert(/^[0-9a-f]{32}$/.test(again));
    // Not without the name of what was unconfirmed, and not with another one.
    assertEquals((await send({ send_anyway: true })).status, "uncertain");
    assertEquals((await send({ again: "0".repeat(32) })).status, "uncertain");
    assertEquals((await call("send", { ...REF, version: draft.version, again: "yes" })).http, 400);
    assertEquals(gmail.sent.length, 1);

    // The confirmed one is lost too. A retry of it, or a second tap, still sends nothing.
    const [a, b] = await Promise.all([send({ again }), send({ again })]);
    assertEquals([a.status, b.status], ["uncertain", "uncertain"]);
    await settled();
    gmail.raw("d1", raw);
    gmail.sending = "ok";
    assertEquals((await send({ again })).status, "uncertain");
    assertEquals(gmail.sent.length, 2);
    assertEquals(tables.rows.outbound_idempotency.length, 2, "each attempt keeps its record");

    // Confirmed again, now for the second attempt.
    const next = (await read(call, "d1")).draft.again;
    assert(next && next !== again);
    assertEquals((await send({ again: next })).status, "sent");
    await settled();
    gmail.raw("d1", raw);
    assertEquals([(await send({ again: next })).status, (await send()).status], ["sent", "sent"]);
    assertEquals(gmail.sent.length, 3);
  });
});

Deno.test("drafts: a send that may still be running cannot be sent again, one that never reported back can", async () => {
  await sending(async (call, gmail, tables) => {
    const { draft } = await read(call, "d1");
    const raw = gmail.source("d1");
    gmail.sending = "lost";
    await call("send", { ...REF, version: draft.version });
    await settled();
    gmail.raw("d1", raw);
    gmail.sending = "ok";
    const [row] = tables.rows.outbound_idempotency;
    const old = (await read(call, "d1")).draft.again;
    row.status = "processing";
    assertEquals((await read(call, "d1")).draft.again, null);
    assertEquals((await call("send", { ...REF, version: draft.version, again: old })).status, "uncertain");
    assertEquals(gmail.sent.length, 1);
    row.created_at = new Date(Date.now() - 11 * 60_000).toISOString();
    const { again } = (await read(call, "d1")).draft;
    // A confirmed send that certainly failed can be repeated with the same confirmation.
    gmail.sending = 401;
    assertEquals((await call("send", { ...REF, version: draft.version, again })).reason, "reconnect");
    await settled();
    gmail.sending = "ok";
    assertEquals((await call("send", { ...REF, version: draft.version, again })).status, "sent");
    assertEquals(gmail.sent.length, 2);
  });
});

/** What Activity can read about direct sends. */
const recorded = (tables: Tables) =>
  Promise.all(tables.rows.scheduled_sends.filter((row) => row.payload_encrypted).map(async (row) => ({
    status: row.status, detail: row.error_detail, sent: !!row.sent_at, by: row.created_by,
    ...JSON.parse(await decryptStoredToken((row.payload as { data: string }).data)),
  })));

const outcomes = async (tables: Tables) => (await recorded(tables)).map((row) => [row.status, row.detail, row.sent]);
const SENT = ["sent", "phone_draft", true];
const NOT_SENT = ["error", "phone_draft_not_sent reconnect", false];
const UNSURE = ["error", "phone_draft delivery_uncertain", false];

Deno.test("drafts: a refused send says why, names only the draft's own address and records the cause alone", async () => {
  const cases = [
    // [status, body, the recipients staging allows, detail, recorded]
    ["ok", {}, "jonas@example.com, eva@example.com", { code: "recipient_not_allowed", next: "recipients", address: "nora@example.com" }, "recipients"],
    [403, { message: "Message rejected. See https://support.example.com/x for nora@example.com" }, "", { code: "provider_refused", next: "provider", said: "Message rejected. See for" }, "provider"],
    [400, { message: "Invalid To header" }, "", { code: "recipients", next: "recipients" }, "recipients"],
    [413, { message: "Request Entity Too Large" }, "", { code: "too_large", next: "edit" }, "provider"],
    [403, { message: "Slow down", errors: [{ reason: "userRateLimitExceeded" }] }, "", { code: "limit", next: "later" }, "limit"],
  ] as const;
  for (const [status, body, allowed, detail, reason] of cases) {
    if (allowed) Deno.env.set("OUTBOUND_RECIPIENT_ALLOWLIST", allowed);
    try {
      await sending(async (call, gmail, tables) => {
        const { draft } = await read(call, "d1");
        Object.assign(gmail, { sending: status, refusal: body });
        const send = () => call("send", { ...REF, version: draft.version });
        assertEquals(await send(), { http: 200, status: "refused", reason, detail });
        await settled();
        const [row] = tables.rows.scheduled_sends;
        assertEquals([row.status, row.error_detail], ["error", `phone_draft_not_sent ${detail.code}`]);
        assert(!JSON.stringify(row).includes("nora@") && !JSON.stringify(row).includes("rejected"));
        // Certainly not sent, so it can be sent again at once.
        Deno.env.delete("OUTBOUND_RECIPIENT_ALLOWLIST");
        gmail.sending = "ok";
        assertEquals([(await send()).status, gmail.sent.length], ["sent", 1]);
      });
    } finally {
      Deno.env.delete("OUTBOUND_RECIPIENT_ALLOWLIST");
    }
  }
});

/** Nothing that acts on a scheduled send may ever see one of these. */
const ended = (tables: Tables) => tables.rows.scheduled_sends.every((row) => row.handed_off_at && (row.status === "error" || row.status === "sent"));

Deno.test("drafts: each attempt leaves one row for Activity, written after it has ended", async () => {
  await sending(async (call, gmail, tables) => {
    const { draft } = await read(call, "d1");
    gmail.sending = 401;
    assertEquals((await call("send", { ...REF, version: draft.version })).reason, "reconnect");
    await settled();
    assertEquals(await outcomes(tables), [NOT_SENT]);
    gmail.sending = "ok";
    gmail.slow = 60;
    const send = () => call("send", { ...REF, version: draft.version });
    const going = Promise.all([send(), send()]);
    await new Promise((done) => setTimeout(done, 40));
    assertEquals(tables.rows.scheduled_sends.length, 1, "nothing while it runs");
    assert((await going).some((answer) => answer.status === "sent"));
    await settled();
    assertEquals((await send()).status, "sent");
    await settled();
    assertEquals(await outcomes(tables), [NOT_SENT, SENT], "a repeat is no attempt");
    assert(ended(tables));
    const [, row] = await recorded(tables);
    assertEquals([row.by, row.to, row.cc, row.bcc, row.subject, row.attachments],
      [USER_ID, ["nora@example.com"], ["jonas@example.com"], ["eva@example.com"], draft.subject, []]);
    const stored = JSON.stringify(tables.rows.scheduled_sends);
    assert(!stored.includes(draft.subject) && !stored.includes("nora@"), "encrypted");
    assert(!("body" in row) && !("bodyText" in row), "the text is not kept");
  });
});

Deno.test("drafts: a send without an answer is recorded as not confirmed, and a held or changed one not at all", async () => {
  await sending(async (call, gmail, tables) => {
    const { draft } = await read(call, "d1");
    gmail.sending = "lost";
    assertEquals((await call("send", { ...REF, version: draft.version })).status, "uncertain");
    await settled();
    assertEquals(await outcomes(tables), [UNSURE]);
  });
  await sending(async (call, gmail, tables) => {
    const { draft } = await read(call, "d1");
    gmail.add("d1", { To: "nora@example.com", Subject: "Rewritten" });
    assertEquals((await call("send", { ...REF, version: draft.version })).status, "changed");
    await settled();
    assertEquals(await recorded(tables), []);
  });
  await sending(async (call, _gmail, tables) => {
    const { draft } = await read(call, "d1");
    assertEquals((await call("send", { ...REF, version: draft.version })).status, "held");
    await settled();
    assertEquals(await recorded(tables), []);
  }, { role: "member" }, COMPANY);
});

Deno.test("drafts: recording adds no read and no wait to a send, and can't stop or repeat it", async () => {
  await sending(async (call, gmail, tables) => {
    const { draft } = await read(call, "d1");
    let reads = 0;
    const get = gmail.drafts.get.bind(gmail.drafts);
    gmail.drafts.get = (id) => (reads++, get(id));
    const answer = tables.answer;
    let tries = 0;
    // The first write fails, and the second lands without an answer.
    harness.setTablesForTests((q) => {
      if (q.target !== "scheduled_sends" || q.method !== "POST") return answer(q);
      if (++tries === 2) answer(q);
      return tries < 3 ? harness.json({ code: "57014" }, 500) : answer(q);
    });
    const before = performance.now();
    assertEquals((await call("send", { ...REF, version: draft.version })).status, "sent");
    assert(performance.now() - before < 2000);
    // The check of the recipients, the check of the version, and the send.
    assert(reads <= 3, `${reads} reads`);
    assertEquals(tables.rows.scheduled_sends.length, 0);
    await new Promise((done) => setTimeout(done, 1100));
    assertEquals([tries, gmail.sent.length, await outcomes(tables)], [3, 1, [SENT]]);
  });
});

Deno.test("drafts: a later attempt never rewrites an email that may have gone out", async () => {
  await sending(async (call, gmail, tables) => {
    const { draft } = await read(call, "d1");
    const raw = gmail.source("d1");
    const send = () => call("send", { ...REF, version: draft.version });
    gmail.sending = "lost";
    assertEquals((await send()).status, "uncertain");
    await settled();
    // The ledger forgets after 24 hours, and the same version gets the same key.
    tables.rows.outbound_idempotency.length = 0;
    tables.rows.scheduled_sends[0].created_at = "2026-12-01T10:00:00.000Z";
    gmail.raw("d1", raw);
    gmail.sending = 401;
    assertEquals((await send()).reason, "reconnect");
    await settled();
    assertEquals(await outcomes(tables), [UNSURE, NOT_SENT]);
    gmail.drafts.delete("d1");
    assertEquals((await send()).status, "gone");
    await settled();
    assertEquals(await outcomes(tables), [UNSURE, NOT_SENT]);
    // This one arrives. The ledger's proof is about it, not about the first.
    gmail.raw("d1", raw);
    gmail.sending = "ok";
    assertEquals((await send()).status, "sent");
    await settled();
    assertEquals((await read(call, "d1")).status, "sent");
    await settled();
    assertEquals(await outcomes(tables), [UNSURE, NOT_SENT, SENT]);
  });
});

Deno.test("drafts: a send found to have gone out corrects its own attempt", async () => {
  await sending(async (call, gmail, tables) => {
    const { draft } = await read(call, "d1");
    const raw = gmail.source("d1");
    gmail.sending = "lost";
    assertEquals((await call("send", { ...REF, version: draft.version })).status, "uncertain");
    await settled();
    gmail.raw("d1", raw);
    const { again } = (await read(call, "d1")).draft;
    assertEquals((await call("send", { ...REF, version: draft.version, again })).status, "uncertain");
    await settled();
    assertEquals(await outcomes(tables), [UNSURE, UNSURE]);
    // The first of the two is the one the ledger settles.
    tables.rows.outbound_idempotency[0].status = "succeeded";
    gmail.raw("d1", raw);
    assertEquals((await read(call, "d1")).status, "sent");
    await settled();
    assertEquals(await outcomes(tables), [SENT, UNSURE]);
  });
});

Deno.test("drafts: a send that outlives the wait is not confirmed at first, and then what it came to", async () => {
  const real = globalThis.setTimeout;
  for (const [sends, last] of [["ok", SENT], [401, NOT_SENT]] as const) {
    await sending(async (call, gmail, tables) => {
      const { draft } = await read(call, "d1");
      gmail.sending = sends;
      gmail.slow = 300;
      // The minute the phone waits, in a tenth of a second.
      globalThis.setTimeout = ((run: () => void, ms?: number) => real(run, ms === 60_000 ? 100 : ms)) as Any;
      try {
        assertEquals((await call("send", { ...REF, version: draft.version })).status, "uncertain");
        await new Promise((done) => real(done, 60));
        assertEquals(await outcomes(tables), [UNSURE]);
        await new Promise((done) => real(done, 350));
        assertEquals([await outcomes(tables), gmail.sent.length], [[last], sends === "ok" ? 1 : 0]);
      } finally {
        globalThis.setTimeout = real;
      }
    });
  }
});

Deno.test("drafts: the assistant's list of scheduled sends leaves out what the phone sent", async () => {
  await sending(async (_call, _gmail, tables) => {
    const row = (error_detail: string | null) => ({ id: crypto.randomUUID(), workspace_id: WORKSPACE, inbox_id: INBOX_ID, status: "sending",
      payload: { to: [], subject: error_detail ?? "" }, payload_encrypted: false, send_at: at(1), created_at: at(1), error_detail });
    tables.rows.scheduled_sends.push(row(null), row("rate_limited"), row("phone_draft"));
    const key = { id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", workspace_id: WORKSPACE, scopes: ["schedule:email"], inbox_ids: null };
    const { result } = await (mcp as Any).dispatchExecutor("schedule_list", {}, key);
    assertEquals(result.structuredContent.scheduled_sends.map((send: Row) => send.subject).sort(), ["", "rate_limited"]);
  });
});

const COMPANY = { visibility: "company", owner_user_id: null, send_approval_required: true };

Deno.test("drafts: a send that is approved and still queued is held everywhere", async () => {
  for (const status of ["pending", "sending"]) {
    await sending(async (call, gmail, tables) => {
      const { draft } = await read(call, "d1");
      assertEquals((await call("send", { ...REF, version: draft.version })).status, "held");
      await settled();
      const approval = tables.rows.send_approvals[0];
      approval.status = "approved";
      const marker: Row = { workspace_id: WORKSPACE, inbox_id: INBOX_ID, payload: { approval_id: approval.id }, payload_encrypted: false,
        status, error_detail: null, created_at: new Date().toISOString() };
      tables.rows.scheduled_sends.push(marker);
      assertEquals((await call("list")).drafts, []);
      assertEquals((await read(call, "d1")).status, "held");
      assertEquals((await call("send", { ...REF, version: draft.version })).status, "held");
      assertEquals((await call("save", { ...REF, version: draft.version, to: draft.to, cc: [], bcc: [], subject: "No" })).status, "held");
      assertEquals((await call("discard", { items: [SEEN] })).results[0].status, "held");
      assertEquals([gmail.sent.length, gmail.trashed.length], [0, 0]);
      // It was refused for certain: an ordinary draft again.
      Object.assign(marker, { status: "error", error_detail: "approved draft_send failed: sender_identity_refused" });
      tables.rows.outbound_idempotency[0].status = "failed";
      assertEquals((await call("list")).drafts.length, 1);
      assertEquals((await read(call, "d1")).draft.unconfirmed, false);
      // Nobody knows whether it went out.
      marker.error_detail = "approved draft_send failed: provider_error";
      assertEquals((await read(call, "d1")).draft.unconfirmed, true);
      assertEquals((await call("send", { ...REF, version: draft.version })).status, "uncertain");
      assertEquals(gmail.sent.length, 0);
    }, { role: "member" }, COMPANY);
  }
});

Deno.test("drafts: an approved send counts from when it ended, however long ago it was approved", async () => {
  const hours = (n: number) => new Date(Date.now() - n * 3_600_000).toISOString();
  // Approved, ended, and whether a second copy is possible now.
  for (const [approved, ended, open] of [[1, 0, true], [30, 0, true], [30, 25, false]] as const) {
    for (const error_detail of ["approved draft_send failed: provider_error", "dispatch interrupted; marked failed to avoid double-send"]) {
      await sending(async (call, gmail, tables) => {
        const id = crypto.randomUUID();
        tables.rows.draft_lineage[0].written_at = hours(40);
        tables.rows.send_approvals.push({ id, workspace_id: WORKSPACE, inbox_id: INBOX_ID, operation: "draft_send", status: "approved",
          expires_at: null, payload_encrypted: true, payload: { v: 1, data: await harness.encryptToken(JSON.stringify({ draft_id: "d1" })) } });
        tables.rows.scheduled_sends.push({ workspace_id: WORKSPACE, inbox_id: INBOX_ID, payload: { approval_id: id }, payload_encrypted: false,
          status: "error", error_detail, created_at: hours(approved), updated_at: hours(ended) });
        const { draft } = await read(call, "d1");
        assertEquals([draft.unconfirmed, draft.earlier], [open, false]);
        assertEquals((await call("send", { ...REF, version: draft.version })).status, open ? "uncertain" : "sent");
        assertEquals(gmail.sent.length, open ? 0 : 1);
        if (!open) return;
        // Written again since: another email, with a warning about the old one.
        tables.rows.draft_lineage[0].written_at = new Date().toISOString();
        const next = (await read(call, "d1")).draft;
        assertEquals([next.unconfirmed, next.earlier], [false, true]);
      });
    }
  }
});

Deno.test("drafts: a changed draft says that an earlier version may have been sent, and can still be sent", async () => {
  const OTHER_KEY = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  for (const by of ["phone", "assistant"]) {
    await sending(async (call, gmail, tables) => {
      const { draft } = await read(call, "d1");
      if (by === "phone") {
        gmail.sending = 503;
        assertEquals((await call("send", { ...REF, version: draft.version })).status, "uncertain");
        gmail.sending = "ok";
        await settled();
      } else {
        await mcp.claimOutboundIdempotency("draft_send", { ...REF, base_revision: 1, idempotency_key: "k" }, { id: OTHER_KEY, workspace_id: WORKSPACE } as Any);
        tables.rows.api_keys = [{ id: OTHER_KEY, workspace_id: WORKSPACE, deleted_at: null }];
      }
      const first = (await read(call, "d1")).draft;
      assertEquals([first.unconfirmed, first.earlier], [true, false]);
      let { version } = draft;
      // Twice, so it is not only the version right before.
      for (const subject of ["Plan 2", "Plan 3"]) {
        const saved = await call("save", { ...REF, version, to: draft.to, cc: [], bcc: [], subject });
        assertEquals([saved.status, saved.draft.unconfirmed, saved.draft.earlier], ["saved", false, true], by);
        version = saved.draft.version;
      }
      const row = tables.rows.outbound_idempotency[0];
      for (const [status, earlier] of [["failed", false], ["unknown", true]]) {
        row.status = status;
        assertEquals((await read(call, "d1")).draft.earlier, earlier);
      }
      const before = gmail.sent.length;
      assertEquals((await call("send", { ...REF, version })).status, "sent");
      assertEquals(gmail.sent.length, before + 1);
    });
  }
});

Deno.test("drafts: on IMAP the warning follows the draft to its new id", async () => {
  const pool = new FakeDialPool(imapServer([
    { name: "INBOX", messages: [] },
    { name: "Drafts", attrs: ["\\Drafts"], messages: [imapDraft(5, "Ours", "two@mcpemails.com")] },
  ] as Any));
  const tables = new Tables();
  tables.line(INBOX_ID, "Drafts:4", at(1), { line_id: "line-a" });
  tables.line(INBOX_ID, "Drafts:5", at(2), { line_id: "line-a", revision: 2 });
  const OTHER_KEY = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  tables.rows.api_keys = [{ id: OTHER_KEY, workspace_id: WORKSPACE, deleted_at: null }];
  await run({ tables, pool }, [await imapInbox({ visibility: "private", owner_user_id: USER_ID })], () => harness.json({}, 404), async (call) => {
    assertEquals((await read(call, "Drafts:5")).draft.earlier, false);
    await mcp.claimOutboundIdempotency("draft_send", { draft_id: "Drafts:4", inbox_id: INBOX_ID, idempotency_key: "k" }, { id: OTHER_KEY, workspace_id: WORKSPACE } as Any);
    const { draft } = await read(call, "Drafts:5");
    assertEquals([draft.unconfirmed, draft.earlier], [false, true]);
  });
  await pool.closeAll();
});

Deno.test("drafts: the list marks a draft whose send is open, in any version, without reading it", async () => {
  const OTHER_KEY = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  const marks = async (call: Call) => Object.fromEntries((await call("list")).drafts.map((d: Row) => [d.id, d.unconfirmed]));
  await sending(async (call, gmail, tables) => {
    gmail.add("d9", { To: "nora@example.com", Subject: "Another" });
    tables.line(INBOX_ID, "d9", at(9));
    assertEquals(await marks(call), { d1: false, d9: false });
    const { draft } = await read(call, "d1");
    gmail.sending = 503;
    assertEquals((await call("send", { ...REF, version: draft.version })).status, "uncertain");
    await settled();
    assertEquals(await marks(call), { d1: true, d9: false });
    // Changed after it: the first version may still have gone out.
    assertEquals((await call("save", { ...REF, version: draft.version, to: draft.to, cc: [], bcc: [], subject: "Plan 2" })).status, "saved");
    assertEquals(await marks(call), { d1: true, d9: false });
    const [row] = tables.rows.outbound_idempotency;
    row.status = "failed";
    assertEquals(await marks(call), { d1: false, d9: false });
    // Never "no" when it is not known.
    tables.broken.add("outbound_idempotency");
    assertEquals(await marks(call), { d1: null, d9: null });
    tables.broken.clear();
    // More versions than are compared.
    row.status = "unknown";
    tables.rows.draft_lineage.find((r) => r.draft_id === "d9")!.revision = 11;
    assertEquals(await marks(call), { d1: true, d9: null });
    // Another workspace's sends are not looked at, and too many to see them all is not a "no".
    tables.rows.api_keys = [{ id: OTHER_KEY, workspace_id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd" }];
    row.api_key_id = OTHER_KEY;
    assertEquals(await marks(call), { d1: false, d9: false });
    tables.rows.api_keys = [{ id: OTHER_KEY, workspace_id: WORKSPACE, deleted_at: at(1) }];
    assertEquals(await marks(call), { d1: true, d9: null });
    for (let i = 0; i < 500; i++) tables.rows.outbound_idempotency.push({ ...row, key_digest: `k${i}`, request_digest: `r${i}` });
    assertEquals(await marks(call), { d1: null, d9: null });
  });
  // IMAP: the send was of the draft's earlier id. The other draft got that number later, in another line.
  const pool = new FakeDialPool(imapServer([
    { name: "INBOX", messages: [] },
    { name: "Drafts", attrs: ["\\Drafts"], messages: [imapDraft(5, "Ours", "two@mcpemails.com"), imapDraft(6, "Other", "three@mcpemails.com")] },
  ] as Any));
  const tables = new Tables();
  tables.line(INBOX_ID, "Drafts:4", at(1), { line_id: "line-a" });
  tables.line(INBOX_ID, "Drafts:5", at(2), { line_id: "line-a", revision: 2 });
  tables.line(INBOX_ID, "Drafts:6", at(3), { line_id: "line-b" });
  tables.rows.api_keys = [{ id: OTHER_KEY, workspace_id: WORKSPACE, deleted_at: null }];
  await run({ tables, pool }, [await imapInbox({ visibility: "private", owner_user_id: USER_ID })], () => harness.json({}, 404), async (call) => {
    await mcp.claimOutboundIdempotency("draft_send", { draft_id: "Drafts:4", inbox_id: INBOX_ID, idempotency_key: "k" }, { id: OTHER_KEY, workspace_id: WORKSPACE } as Any);
    assertEquals(await marks(call), { "Drafts:5": true, "Drafts:6": false });
  });
  await pool.closeAll();
});

Deno.test("drafts: the assistant's own send of the draft that is running or unconfirmed stops the phone's", async () => {
  const OTHER_KEY = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  for (const args of [{ draft_id: "d1" }, { ...REF, action: "send" }, { ...REF, base_revision: 1 }]) {
    await sending(async (call, gmail, tables) => {
      // Claimed the way the assistant's call claims it.
      const claim = await mcp.claimOutboundIdempotency("draft_send", { ...args, idempotency_key: "k" }, { id: OTHER_KEY, workspace_id: WORKSPACE } as Any);
      assertEquals(claim?.kind, "proceed");
      tables.rows.api_keys = [{ id: OTHER_KEY, workspace_id: WORKSPACE, deleted_at: null }];
      const { draft } = await read(call, "d1");
      assertEquals(draft.unconfirmed, true);
      assertEquals((await call("send", { ...REF, version: draft.version })).status, "uncertain");
      const row = tables.rows.outbound_idempotency[0];
      // The draft was written again after that send: it is another email now.
      row.created_at = at(0);
      assertEquals((await read(call, "d1")).draft.unconfirmed, false);
      Object.assign(row, { created_at: new Date().toISOString(), status: "failed" });
      assertEquals((await call("send", { ...REF, version: draft.version })).status, "sent");
      assertEquals(gmail.sent.length, 1);
    });
  }
});

Deno.test("drafts: a database that does not answer is a temporary error, never a draft that is gone", async () => {
  for (const table of ["draft_lineage", "scheduled_sends", "send_approvals", "outbound_idempotency"]) {
    await sending(async (call, gmail, tables) => {
      const { draft } = await read(call, "d1");
      tables.broken.add(table);
      assertEquals(await read(call, "d1"), { http: 200, status: "failed", reason: "unavailable" }, table);
      assertEquals(await call("send", { ...REF, version: draft.version }), { http: 200, ...refused("our_side") });
      if (table !== "outbound_idempotency") {
        assertEquals((await call("save", { ...REF, version: draft.version, to: draft.to, cc: [], bcc: [], subject: "x" })).status, "failed");
        assertEquals((await call("discard", { items: [SEEN] })).results[0].status, "failed");
      }
      assertEquals([gmail.sent.length, gmail.trashed.length], [0, 0]);
    });
  }
});

Deno.test("drafts: a discard is of the version that was shown, or of the draft as it was listed", async () => {
  await sending(async (call, gmail, tables) => {
    const { draft } = await read(call, "d1");
    gmail.add("d1", { To: "nora@example.com", Subject: "Rewritten" }, "Words nobody saw");
    assertEquals((await call("discard", { items: [{ ...REF, version: draft.version }] })).results[0].status, "changed");
    const listed = (await call("list")).drafts[0];
    tables.rows.draft_lineage[0].written_at = at(9);
    assertEquals((await call("discard", { items: [{ ...REF, written_at: listed.written_at }] })).results[0].status, "changed");
    assertEquals(tables.rows.draft_lineage[0].closed_at, null);
    assertEquals((await call("discard", { items: [REF] })).http, 400, "it has to say which");
    assertEquals(gmail.trashed, []);
    const now = (await read(call, "d1")).draft.version;
    assertEquals((await call("discard", { items: [{ ...REF, version: now }] })).results[0].status, "discarded");
    assertEquals(gmail.trashed, ["d1"]);
  });
});

Deno.test("drafts: an Outlook draft that was sent is never offered again and its email is never discarded", async () => {
  const ref = { inbox_id: INBOX_ID, draft_id: "AAMk1" };
  const graph = async (body: (call: Call, tables: Tables, box: { sent: boolean; calls: string[] }) => Promise<void>) => {
    const tables = new Tables();
    tables.line(INBOX_ID, "AAMk1", at(1));
    const box = { sent: false, calls: [] as string[] };
    await run({ tables }, [await harness.inboxRow("outlook", { visibility: "private", owner_user_id: USER_ID })], (c) => {
      box.calls.push(`${c.method} ${new URL(c.url).pathname}`);
      if (c.url.includes("/move")) return harness.json({ id: "AAMk1" }, 201);
      if (c.url.endsWith("/send")) return harness.json({ error: { code: "ServiceUnavailable" } }, 503);
      return harness.json({
        id: "AAMk1", isDraft: !box.sent, subject: "Plan", body: { contentType: "text", content: "Hi" }, ccRecipients: [], bccRecipients: [], replyTo: [],
        toRecipients: [{ emailAddress: { address: "nora@example.com" } }], from: { emailAddress: { address: "owner@outlook-harness.example" } },
      });
    }, (call) => body(call, tables, box));
  };
  const uses: Record<string, (call: Call, version: string) => Promise<string>> = {
    read: async (call) => (await read(call, "AAMk1")).status,
    save: async (call, version) => (await call("save", { ...ref, version, to: ["nora@example.com"], cc: [], bcc: [], subject: "x" })).status,
    send: async (call, version) => (await call("send", { ...ref, version })).status,
    discard: async (call, version) => (await call("discard", { items: [{ ...ref, version }] })).results[0].status,
    listed: async (call) => (await call("discard", { items: [{ ...ref, written_at: at(1) }] })).results[0].status,
  };
  for (const lost of [true, false]) {
    for (const [name, use] of Object.entries(uses)) {
      await graph(async (call, tables, box) => {
        const { draft } = await read(call, "AAMk1");
        if (lost) assertEquals((await call("send", { ...ref, version: draft.version })).status, "uncertain");
        await settled();
        // An earlier one that never arrived stays as it is.
        const [first] = tables.rows.scheduled_sends;
        if (lost) tables.rows.scheduled_sends.push({ ...first, id: crypto.randomUUID(), created_at: "2026-12-01T10:00:00.000Z" });
        box.sent = true;
        box.calls.length = 0;
        assertEquals(await use(call, draft.version), "sent", name);
        assertEquals(box.calls.filter((c) => !c.startsWith("GET")), [], "the sent email is not touched");
        assertEquals(tables.rows.draft_lineage[0].closed_reason, "sent");
        await settled();
        assertEquals((await read(call, "AAMk1")).status, "sent");
        await settled();
        assertEquals(await outcomes(tables), lost ? [SENT, UNSURE] : [], name);
      });
    }
  }
});

// ── editing ─────────────────────────────────────────────────────────────────

const SIGN = '<div class="mcpemails-signature"><b>Kari</b><br><a href="https://example.com">example.com</a></div>';
const QUOTE = '<div class="gmail_quote">On Mon, Nora &lt;nora@example.com&gt; wrote:<br><blockquote>Can we <b>meet</b>?</blockquote></div>';
const TAIL = "\n\n-- \nKari\nexample.com\n\nOn Mon, 14 Dec 2026 at 10:00, Nora <nora@example.com> wrote:\n> Can we meet?";

function reply(html = `Hi Nora,<br><br>Friday works.${SIGN}\n${QUOTE}`, text = `Hi Nora,\n\nFriday works.${TAIL}`) {
  return ["From: owner@gmail-harness.example", "To: nora@example.com", "Subject: Re: Meeting", "In-Reply-To: <a1@example.com>",
    "References: <a0@example.com> <a1@example.com>", "MIME-Version: 1.0", 'Content-Type: multipart/mixed; boundary="m"', "",
    "--m", 'Content-Type: multipart/alternative; boundary="a"', "",
    "--a", "Content-Type: text/plain; charset=utf-8", "", text.replaceAll("\n", "\r\n"),
    "--a", "Content-Type: text/html; charset=utf-8", "", html, "--a--",
    "--m", 'Content-Type: application/pdf; name="plan.pdf"', "Content-Transfer-Encoding: base64",
    'Content-Disposition: attachment; filename="plan.pdf"', "", btoa("pdf bytes"), "--m--", ""].join("\r\n");
}
const decoded = (raw: string) =>
  raw.replace(/\r\n/g, "\n").replace(/(base64\n(?:[^\n]+\n)*\n)([A-Za-z0-9+/=\n]+)/g, (_, head, data) =>
    head + new TextDecoder().decode(Uint8Array.from(atob(data.replace(/\n/g, "")), (c) => c.charCodeAt(0))) + "\n");

Deno.test("drafts: an edit keeps the thread, the file, the quoted original and the signature, and can then be sent", async () => {
  await sending(async (call, gmail, tables) => {
    gmail.raw("d1", reply());
    const { draft } = await read(call, "d1");
    assertEquals(draft.edit.body, "Hi Nora,\n\nFriday works.");
    assertEquals(draft.edit.signature, "Kari\nexample.com");
    assert(draft.edit.quote.includes("> Can we meet?"));
    assertEquals(draft.attachments.map((a: Row) => a.name), ["plan.pdf"]);

    const saved = await call("save", { ...REF, version: draft.version, to: draft.to, cc: ["jonas@example.com"], bcc: [], subject: "Re: Meeting", body: "Hi Nora,\n\nMonday <is> better." });
    assertEquals(saved.status, "saved");
    assert(saved.draft.version !== draft.version);
    assertEquals([saved.draft.cc, saved.draft.edit.body], [["jonas@example.com"], "Hi Nora,\n\nMonday <is> better."]);
    assertEquals([saved.draft.edit.signature, saved.draft.edit.quote], [draft.edit.signature, draft.edit.quote]);
    const raw = decoded(gmail.source("d1"));
    assert(/In-Reply-To: <a1@example.com>/.test(raw) && /References: <a0@example.com>\s+<a1@example.com>/.test(raw), raw);
    assert(raw.includes("pdf bytes") && raw.includes("plan.pdf"));
    assert(raw.includes("Monday &lt;is&gt; better.") && raw.includes(QUOTE) && raw.includes("<b>Kari</b>"), raw);
    assertEquals(tables.rows.draft_lineage.at(-1)!.written_by, "user");

    assertEquals((await call("send", { ...REF, version: draft.version })).status, "changed");
    assertEquals((await call("send", { ...REF, version: saved.draft.version })).status, "sent");
    assertEquals(gmail.sent.length, 1);
  });
});

Deno.test("drafts: formatting that a text edit would lose is not offered for editing, and a forced one writes nothing", async () => {
  await sending(async (call, gmail) => {
    gmail.raw("d1", reply(`Hi <b>Nora</b>,<br><br>Friday works.${SIGN}\n${QUOTE}`));
    const before = gmail.source("d1");
    const { draft } = await read(call, "d1");
    assertEquals([draft.edit.body, draft.html.includes("<b>Nora</b>")], [null, true]);
    const change = { ...REF, version: draft.version, to: ["eva@example.com"], cc: [], bcc: [], subject: "New subject" };
    assertEquals((await call("save", { ...change, body: "Plain now" })).status, "unsupported");
    assertEquals(gmail.source("d1"), before);
    // Who it goes to and the subject can still change, and the formatting stays.
    const saved = await call("save", change);
    assertEquals([saved.status, saved.draft.to, saved.draft.subject], ["saved", ["eva@example.com"], "New subject"]);
    assert(decoded(gmail.source("d1")).includes("<b>Nora</b>"));
  });
});

const EMPTY = { to: [], cc: [], bcc: [], subject: "", body: "" };

Deno.test("drafts: an unfinished draft can be saved on Gmail, with and without an HTML version", async () => {
  for (const html of [false, true]) {
    await sending(async (call, gmail) => {
      if (html) {
        gmail.raw("d1", ["From: owner@gmail-harness.example", "To: nora@example.com", "Subject: Plan", "MIME-Version: 1.0",
          'Content-Type: multipart/alternative; boundary="a"', "", "--a", "Content-Type: text/plain; charset=utf-8", "", "Hello there.",
          "--a", "Content-Type: text/html; charset=utf-8", "", "Hello there.", "--a--", ""].join("\r\n"));
      }
      const { draft } = await read(call, "d1");
      const saved = await call("save", { ...REF, version: draft.version, ...EMPTY });
      assertEquals(saved.status, "saved");
      assertEquals([saved.draft.to, saved.draft.cc, saved.draft.bcc, saved.draft.subject, saved.draft.edit?.body], [[], [], [], "", ""]);
      assert(!gmail.source("d1").includes("Hello"), gmail.source("d1"));
      assertEquals((await call("send", { ...REF, version: saved.draft.version })).reason, "recipients");
      const filled = await call("save", { ...REF, version: saved.draft.version, ...EMPTY, bcc: ["eva@example.com"], body: "Back" });
      assertEquals([filled.status, filled.draft.bcc, filled.draft.edit.body], ["saved", ["eva@example.com"], "Back"]);
      assertEquals(gmail.sent.length, 0);
    });
  }
});

Deno.test("drafts: an unfinished draft can be saved on Outlook", async () => {
  const people = (list: string[]) => list.map((address) => ({ emailAddress: { address } }));
  let mail: Row = { id: "AAMk1", isDraft: true, subject: "Plan", body: { contentType: "text", content: "Hi" }, replyTo: [],
    toRecipients: people(["nora@example.com"]), ccRecipients: people(["eva@example.com"]), bccRecipients: [], from: { emailAddress: { address: "owner@outlook-harness.example" } } };
  const tables = new Tables();
  tables.line(INBOX_ID, "AAMk1", at(1));
  await run({ tables }, [await harness.inboxRow("outlook", { visibility: "private", owner_user_id: USER_ID })], (c) => {
    if (c.method === "PATCH") mail = { ...mail, ...JSON.parse(c.body!) };
    return harness.json(mail);
  }, async (call) => {
    const { draft } = await read(call, "AAMk1");
    const saved = await call("save", { inbox_id: INBOX_ID, draft_id: "AAMk1", version: draft.version, ...EMPTY });
    assertEquals([saved.status, saved.draft?.to, saved.draft?.cc, saved.draft?.subject, saved.draft?.edit?.body], ["saved", [], [], "", ""]);
  });
});

Deno.test("drafts: an unfinished draft can be saved on IMAP", async () => {
  const pool = new FakeDialPool(imapServer([
    { name: "INBOX", messages: [] },
    { name: "Drafts", attrs: ["\\Drafts"], messages: [imapDraft(4, "Ours", "one@mcpemails.com")] },
  ] as Any));
  const tables = new Tables();
  tables.line(INBOX_ID, "Drafts:4", at(2));
  await run({ tables, pool }, [await imapInbox({ visibility: "private", owner_user_id: USER_ID })], () => harness.json({}, 404), async (call) => {
    const { draft } = await read(call, "Drafts:4");
    const saved = await call("save", { inbox_id: INBOX_ID, draft_id: "Drafts:4", version: draft.version, ...EMPTY });
    // The fake server keeps no appended message, so nothing is read back. Gmail shares the message it builds.
    assertEquals(saved.status, "saved");
  });
  await pool.closeAll();
});

Deno.test("drafts: a save against another version writes nothing, and so does a bad address", async () => {
  await sending(async (call, gmail) => {
    const { draft } = await read(call, "d1");
    const change = { ...REF, version: draft.version, to: draft.to, cc: [], bcc: [], subject: "Mine" };
    assertEquals((await call("save", { ...change, to: ["not an address"] })).status, "recipients");
    gmail.add("d1", { To: "nora@example.com", Subject: "The assistant rewrote it" });
    assertEquals((await call("save", change)).status, "changed");
    assert(gmail.source("d1").includes("The assistant rewrote it"));
  });
});

Deno.test("drafts: a sender other than the mailbox is shown and cannot be edited here", async () => {
  await sending(async (call) => {
    const { draft } = await read(call, "d1");
    assertEquals([draft.from, draft.edit], ["alias@example.com", null]);
  }, {}, {}, { From: "alias@example.com" });
});

Deno.test("drafts: a name stored with an address survives an edit made with bare addresses", async () => {
  await sending(async (call, gmail) => {
    gmail.add("d1", { To: "Nora Lind <nora@example.com>", Subject: "Plan" });
    const { draft } = await read(call, "d1");
    const saved = await call("save", { ...REF, version: draft.version, to: ["nora@example.com", "jonas@example.com"], cc: [], bcc: [], subject: "Plan B" });
    assertEquals(saved.status, "saved");
    const raw = gmail.source("d1");
    assert(/To: .*Nora Lind.* <nora@example.com>, jonas@example.com/.test(raw), raw);
  });
});

Deno.test("draft split: plain text, a plain HTML version, and versions that disagree", () => {
  const plain = splitDraft("One\r\ntwo\r\n", null)!;
  assertEquals([plain.body, plain.compose("Three")], ["One\ntwo", { text: "Three\n" }]);
  assertEquals(splitDraft("One\n\ntwo", "<p>One</p><p>two</p>")?.body, "One\n\ntwo");
  assertEquals(splitDraft("One", "<p>Another</p>"), null);
  assertEquals(splitDraft(null, "<p>One</p>"), null);
  assertEquals(splitDraft("One", '<p>One <a href="https://example.com">x</a></p>'), null);
});

Deno.test("drafts: an Outlook reply is edited inside the document Exchange stores, line breaks included", async () => {
  const quote = '<hr tabindex="-1" style="display:inline-block; width:98%"><div id="divRplyFwdMsg" dir="ltr"><b>From:</b> Nora<br><b>Sent:</b> Monday<br><b>Subject:</b> Meeting</div><div><p>Can we <b>meet</b>?</p></div>';
  const page = (words: string) => `<html><head>\r\n<meta http-equiv="Content-Type" content="text/html; charset=utf-8"></head><body>${words}</body></html>`;
  for (const [words, edited] of [
    [`Hi Nora,<br><br>Friday works. ${SIGN}${quote}`, `Monday &lt;is&gt;<br>\nbetter.<br>\n<br>\nKari ${SIGN}${quote}`],
    [`<div style="white-space:pre-wrap">Hi Nora,<br><br>Friday works.</div>${quote}`, `<div style="white-space:pre-wrap">Monday &lt;is&gt;<br>better.<br><br>Kari</div>${quote}`],
  ]) {
    const patches: Any[] = [];
    let mail: Row = { id: "AAMk1", isDraft: true, subject: "Re: Meeting", body: { contentType: "html", content: page(words) }, replyTo: [],
      toRecipients: [{ emailAddress: { address: "nora@example.com" } }], ccRecipients: [], bccRecipients: [], from: { emailAddress: { address: "owner@outlook-harness.example" } } };
    const tables = new Tables();
    tables.line(INBOX_ID, "AAMk1", at(1));
    await run({ tables }, [await harness.inboxRow("outlook", { visibility: "private", owner_user_id: USER_ID })], (c) => {
      if (c.method === "PATCH") {
        patches.push(JSON.parse(c.body!));
        mail = { ...mail, ...patches.at(-1) };
      }
      return harness.json(mail);
    }, async (call) => {
      const { draft } = await read(call, "AAMk1");
      assertEquals(draft.edit.body, "Hi Nora,\n\nFriday works.");
      assert(draft.edit.quote.endsWith("Can we meet?") && !!draft.edit.signature === words.includes(SIGN));
      const saved = await call("save", { inbox_id: INBOX_ID, draft_id: "AAMk1", version: draft.version, to: draft.to, cc: [], bcc: [], subject: draft.subject, body: "Monday <is>\nbetter.\n\nKari" });
      assertEquals(saved.status, "saved");
      assertEquals(patches.map((patch) => patch.body), [{ contentType: "html", content: page(edited) }]);
      assertEquals([saved.draft.edit.body, saved.draft.edit.signature, saved.draft.edit.quote], ["Monday <is>\nbetter.\n\nKari", draft.edit.signature, draft.edit.quote]);
    });
  }
});
