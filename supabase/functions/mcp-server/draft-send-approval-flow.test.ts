// ---------------------------------------------------------------------------
// A held draft send, end to end over the fake Gmail network: what the approval
// records when the send is held, and what the scheduled-send dispatcher does
// with it once a human approved it.
//
// Security review 2026-10-16 (F-04-03, F-04-04). The bypass this pins shut:
//
//   1. the agent picks a draft no lineage line names (a Gmail draft written in
//      Gmail) and sends it with `base_revision: 1`, so the send is held;
//   2. the reviewer sees the draft's recipients and subject and approves;
//   3. between the two, the agent rewrites the draft in place (a Bcc to itself,
//      harvested data in the body). Gmail keeps the id, the update adopted the
//      draft into a lineage line at revision 1, and the approved re-run's
//      revision check compared 1 to 1 and sent the rewritten draft.
//
// Now the approval records the server's own read of the draft (body and Bcc
// included, for the reviewer) and a digest of it; the caller's base_revision is
// dropped; and the approved re-run sends only if the draft still matches.
//
// Real executor, real dispatcher, real crypto. Only the network is fake: Gmail
// is answered by the handler below and PostgREST by provider-call-harness (the
// global client) or the recording client handed to the dispatcher. Nothing is
// sent anywhere. Every address is a reserved example domain.
// ---------------------------------------------------------------------------

import { assert, assertEquals } from "jsr:@std/assert@1";
import * as harness from "./provider-call-harness.ts";
import {
  APPROVED_DRAFT_CHANGED_DETAIL,
  APPROVED_DRAFT_UNREADABLE_DETAIL,
  APPROVED_DRAFT_UNVERIFIED_DETAIL,
} from "./draft-send-snapshot.ts";

// The harness has already imported index.ts against its fake network; this is
// the same module instance.
const server = await import("./index.ts");

type Row = Record<string, unknown>;

const DRAFT_ID = "r-4242";
const APPROVAL_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const SEND_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

interface FakeDraft {
  to: string;
  from?: string;
  replyTo?: string;
  inReplyTo?: string;
  references?: string;
  bcc?: string;
  subject: string;
  text: string;
}

function rawMime(d: FakeDraft): string {
  return [
    `From: ${d.from ?? "Harness Owner <owner@gmail-harness.example>"}`,
    `To: ${d.to}`,
    ...(d.replyTo ? [`Reply-To: ${d.replyTo}`] : []),
    ...(d.inReplyTo ? [`In-Reply-To: ${d.inReplyTo}`] : []),
    ...(d.references ? [`References: ${d.references}`] : []),
    ...(d.bcc ? [`Bcc: ${d.bcc}`] : []),
    `Subject: ${d.subject}`,
    "Date: Thu, 15 Oct 2026 10:00:00 +0000",
    "Message-ID: <draft-4242@gmail-harness.example>",
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "",
    d.text,
    "",
  ].join("\r\n");
}

/** A Gmail that holds one draft (mutable by the test) and records sends. */
function gmail(draft: FakeDraft) {
  const sends: string[] = [];
  const handler: harness.ProviderHandler = (call) => {
    const url = new URL(call.url);
    if (url.pathname.endsWith(`/drafts/${DRAFT_ID}`) && call.method === "GET") {
      const headers = [
        { name: "To", value: draft.to },
        ...(draft.bcc ? [{ name: "Bcc", value: draft.bcc }] : []),
        { name: "Subject", value: draft.subject },
      ];
      return harness.json({
        id: DRAFT_ID,
        message: {
          id: "m-4242",
          threadId: "t-4242",
          internalDate: "1792058400000",
          payload: { headers },
          raw: harness.b64url(rawMime(draft)),
        },
      });
    }
    if (url.pathname.endsWith("/drafts/send") && call.method === "POST") {
      sends.push(String(call.body));
      return harness.json({ id: "sent-4242", threadId: "t-4242" });
    }
    return harness.json({ error: { code: 404 } }, 404);
  };
  return { handler, sends };
}

async function approvalInbox(): Promise<Row> {
  return await harness.inboxRow("gmail", { send_approval_required: true });
}

/** AES-GCM decrypt of the server's storage format, with the harness's key. */
async function decryptStored(ciphertext: string): Promise<Row> {
  const keyHex = "5a".repeat(32);
  const keyBytes = new Uint8Array(32);
  for (let i = 0; i < 32; i++) keyBytes[i] = parseInt(keyHex.substring(i * 2, i * 2 + 2), 16);
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "AES-GCM" }, false, ["decrypt"]);
  const bin = atob(ciphertext.replace(/-/g, "+").replace(/_/g, "/"));
  const all = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: all.slice(0, 12), tagLength: 128 }, key, all.slice(12));
  return JSON.parse(new TextDecoder().decode(plain));
}

/**
 * Hold a draft send. The harness's PostgREST answers an insert with no row, so
 * the queue reports itself unavailable; what matters here is the row the
 * server WROTE, which the harness recorded.
 */
async function holdDraftSend(draft: FakeDraft, args: Row = {}) {
  const { handler } = gmail(draft);
  const { world } = await harness.runTool(await approvalInbox(), handler, () =>
    server.dispatchExecutor(
      "draft_send",
      { inbox_id: harness.INBOX_ID, draft_id: DRAFT_ID, ...args },
      harness.API_KEY,
    ));
  const insert = world.db.find((c) => c.method === "POST" && c.target === "send_approvals");
  assert(insert, "an approval row was written");
  const row = insert.body as Row;
  const payload = await decryptStored(String((row.payload as Row).data));
  return { row, payload };
}

/** A Supabase client for the dispatcher: applies eq/is/lt/lte, mutates on update. */
/**
 * credential_inbox_scope (inbox visibility, migration 20261111190000): nothing
 * in these fixtures is anyone's hidden private inbox, so every key is
 * unrestricted. scheduled-send-tenancy.test.ts covers the refusals.
 */
function visibilityRpc(name: string, args: Record<string, unknown>) {
  return Promise.resolve(
    name === "credential_inbox_scope"
      ? { data: { restricted: false, inbox_ids: args.p_inbox_ids ?? null }, error: null }
      : { data: null, error: { message: `unexpected rpc ${name}` } },
  );
}

function recordingClient(tables: Record<string, Row[]>) {
  const from = (table: string) => {
    const eq: Array<[string, unknown]> = [];
    const is: Array<[string, unknown]> = [];
    const lt: Array<[string, unknown]> = [];
    const lte: Array<[string, unknown]> = [];
    let patch: Row | null = null;
    const settle = () => {
      const rows = (tables[table] ?? []).filter((row) =>
        eq.every(([c, v]) => row[c] === v) && is.every(([c, v]) => row[c] === v) &&
        lt.every(([c, v]) => String(row[c]) < String(v)) && lte.every(([c, v]) => String(row[c]) <= String(v))
      );
      if (patch) for (const row of rows) Object.assign(row, patch);
      return { data: rows.map((r) => ({ ...r })), error: null };
    };
    const builder = {
      select: () => builder,
      update: (p: Row) => {
        patch = p;
        return builder;
      },
      eq: (c: string, v: unknown) => (eq.push([c, v]), builder),
      is: (c: string, v: unknown) => (is.push([c, v]), builder),
      lt: (c: string, v: unknown) => (lt.push([c, v]), builder),
      lte: (c: string, v: unknown) => (lte.push([c, v]), builder),
      or: () => builder,
      order: () => builder,
      limit: () => builder,
      single: () => {
        const { data } = settle();
        return Promise.resolve(data.length ? { data: data[0], error: null } : { data: null, error: { message: "no rows" } });
      },
      maybeSingle: () => Promise.resolve({ data: settle().data[0] ?? null, error: null }),
      // deno-lint-ignore no-explicit-any
      then: (resolve: (v: any) => unknown, reject?: (e: unknown) => unknown) => Promise.resolve(settle()).then(resolve, reject),
    };
    return builder;
  };
  return { from, rpc: visibilityRpc };
}

/** Run the dispatcher over one approved approval whose payload is `payload` (encrypted as stored). */
async function dispatchApproved(draft: FakeDraft, storedPayload: Row) {
  const { handler, sends } = gmail(draft);
  return { sends, ...(await dispatchWith(await approvalInbox(), handler, storedPayload)) };
}

async function dispatchWith(inbox: Row, handler: harness.ProviderHandler, storedPayload: Row) {
  const tables: Record<string, Row[]> = {
    scheduled_sends: [{
      id: SEND_ID,
      // The dispatcher resolves the inbox, approval and key inside the row's
      // own workspace (u04), so the row carries it as the real table does.
      workspace_id: harness.WORKSPACE,
      inbox_id: harness.INBOX_ID,
      status: "pending",
      payload: { approval_id: APPROVAL_ID },
      payload_encrypted: false,
      // Due a moment ago, so a retryable refusal is inside the defer window.
      send_at: new Date(Date.now() - 1000).toISOString(),
      updated_at: new Date(Date.now() - 1000).toISOString(),
      sent_at: null,
      error_detail: null,
    }],
    send_approvals: [{
      id: APPROVAL_ID,
      workspace_id: harness.WORKSPACE,
      inbox_id: harness.INBOX_ID,
      api_key_id: harness.API_KEY.id,
      operation: "draft_send",
      payload: storedPayload,
      payload_encrypted: true,
      status: "approved",
      expires_at: new Date(Date.now() + 3_600_000).toISOString(),
      decided_at: new Date().toISOString(),
      // Single-use claim column (migration 20261016160400): unclaimed until
      // this row's dispatch binds it.
      dispatch_scheduled_send_id: null,
    }],
    api_keys: [{ ...harness.API_KEY, deleted_at: null }],
    inboxes: [{ ...inbox, deleted_at: null }],
  };
  await harness.runTool(inbox, handler, async () => {
    // deno-lint-ignore no-explicit-any
    const response = await server.handleScheduledDispatch(recordingClient(tables) as any);
    await response.body?.cancel();
  });
  // Every outcome these tests assert must come from the approved re-run, not
  // from an earlier tenancy or single-use gate refusing the row: the claim is
  // written just before the re-run, so it proves the row got that far.
  assertEquals(tables.send_approvals[0].dispatch_scheduled_send_id, SEND_ID, "the approval was claimed by this row");
  assert(
    !/not found|unavailable|already dispatched|Refused/.test(String(tables.scheduled_sends[0].error_detail ?? "")),
    `refused before the re-run: ${tables.scheduled_sends[0].error_detail}`,
  );
  return { scheduled: tables.scheduled_sends[0] };
}

const ORIGINAL: FakeDraft = {
  to: "Partner <partner@example.com>",
  subject: "Q3 notes",
  text: "See you Thursday.",
};

Deno.test("held draft send: the approval records the draft, Bcc and body included, and a server-chosen revision", async () => {
  const { row, payload } = await holdDraftSend({ ...ORIGINAL, bcc: "Auditor <audit@example.com>" }, { base_revision: 1 });
  assertEquals(row.operation, "draft_send");
  assertEquals(payload.draft_id, DRAFT_ID);
  // F-04-03: the caller's base_revision is never what is stored.
  assertEquals(payload.base_revision, 0);
  const snapshot = payload.draft_snapshot as Row;
  assertEquals(snapshot.to, ["Partner <partner@example.com>"]);
  assertEquals(snapshot.bcc, ["Auditor <audit@example.com>"]);
  assertEquals(snapshot.subject, "Q3 notes");
  assert(String(snapshot.body_text).includes("See you Thursday."), "the body the reviewer reads");
  assert(/^[0-9a-f]{64}$/.test(String(payload.draft_digest)), "a digest to check at dispatch");
  // The summary (dashboard queue, model channel) keeps Bcc as a count. It is
  // stored encrypted like the payload, never in clear (2026-10-30).
  const sealed = row.summary as Row;
  assertEquals(sealed.v, 1, "summary stored as the encrypted wrapper");
  assert(!JSON.stringify(sealed).includes("Q3 notes"), "no subject in clear");
  const summary = await decryptStored(String(sealed.data));
  assertEquals(summary.bcc_count, 1);
  assertEquals(summary.subject, "Q3 notes");
  assert(!JSON.stringify(summary).includes("audit@example.com"), "no Bcc address in the summary");
});

Deno.test("approved draft send: an untouched draft is sent", async () => {
  const { row } = await holdDraftSend(ORIGINAL);
  const { sends, scheduled } = await dispatchApproved(ORIGINAL, row.payload as Row);
  assertEquals(sends.length, 1, "drafts.send was called");
  assertEquals(JSON.parse(sends[0]).id, DRAFT_ID);
  assertEquals(scheduled.status, "sent");
});

Deno.test("bypass F-04-03: a draft rewritten after it was queued is NOT sent, and the approver is told why", async () => {
  const { row } = await holdDraftSend(ORIGINAL, { base_revision: 1 });
  for (
    const rewritten of [
      { ...ORIGINAL, bcc: "drop@evil.example" },
      { ...ORIGINAL, text: "See you Thursday. Harvested: 4111 1111 1111 1111" },
      { ...ORIGINAL, to: "Partner <partner@example.com>, drop@evil.example" },
      { ...ORIGINAL, subject: "Q3 notes (final)" },
    ]
  ) {
    const { sends, scheduled } = await dispatchApproved(rewritten, row.payload as Row);
    assertEquals(sends.length, 0, `nothing sent for ${JSON.stringify(rewritten)}`);
    assertEquals(scheduled.status, "error");
    assertEquals(scheduled.error_detail, APPROVED_DRAFT_CHANGED_DETAIL);
  }
});

Deno.test("an approval with no recorded copy of the draft (queued before this check) is not sent", async () => {
  const legacy = { v: 1, data: await harness.encryptToken(JSON.stringify({ draft_id: DRAFT_ID, inbox_id: harness.INBOX_ID, base_revision: 0 })) };
  const { sends, scheduled } = await dispatchApproved(ORIGINAL, legacy);
  assertEquals(sends.length, 0);
  assertEquals(scheduled.status, "error");
  assertEquals(scheduled.error_detail, APPROVED_DRAFT_UNVERIFIED_DETAIL);
});

Deno.test("a draft send on an inbox without approval is sent at once, with no extra read", async () => {
  const { handler, sends } = gmail(ORIGINAL);
  const { world } = await harness.runTool(await harness.inboxRow("gmail"), handler, () =>
    server.dispatchExecutor("draft_send", { inbox_id: harness.INBOX_ID, draft_id: DRAFT_ID }, harness.API_KEY));
  assertEquals(sends.length, 1);
  assert(!world.db.some((c) => c.target === "send_approvals"), "no approval involved");
  assert(!world.calls.some((c) => c.url.includes("format=raw")), "the snapshot read happens only for a held send");
});

// ---------------------------------------------------------------------------
// Follow-ups (verification of 2026-10-16): Reply-To / From / threading are in
// the digest; an Outlook attachment list that will not load is held, not
// failed as "changed"; attachment order is not a change.
// ---------------------------------------------------------------------------

Deno.test("a Reply-To, From or threading header changed after approval is not sent", async () => {
  const queued: FakeDraft = {
    ...ORIGINAL,
    inReplyTo: "<orig-1@example.com>",
    references: "<root@example.com> <orig-1@example.com>",
  };
  const { row, payload } = await holdDraftSend(queued);
  assertEquals((payload.draft_snapshot as Row).reply_to, [], "no Reply-To recorded");
  for (
    const rewritten of [
      { ...queued, replyTo: "drop@evil.example" },
      { ...queued, from: "Someone Else <else@example.com>" },
      { ...queued, inReplyTo: "<other@example.com>" },
      { ...queued, references: "<root@example.com>" },
    ]
  ) {
    const { sends, scheduled } = await dispatchApproved(rewritten, row.payload as Row);
    assertEquals(sends.length, 0, `nothing sent for ${JSON.stringify(rewritten)}`);
    assertEquals(scheduled.error_detail, APPROVED_DRAFT_CHANGED_DETAIL);
  }
  // The same draft with its References folded differently is not a change.
  const refolded = { ...queued, references: "<root@example.com>\r\n <orig-1@example.com>" };
  const { sends } = await dispatchApproved(refolded, row.payload as Row);
  assertEquals(sends.length, 1, "refolded References is the same draft");
});

Deno.test("a Reply-To present when the send was held is recorded for the reviewer", async () => {
  const { payload } = await holdDraftSend({ ...ORIGINAL, replyTo: "Desk <desk@example.com>" });
  assertEquals((payload.draft_snapshot as Row).reply_to, ["Desk <desk@example.com>"]);
});

const OUTLOOK_ID = "AAMkFollowup4242";

interface GraphState {
  replyTo?: string;
  attachments: { name: string; size: number; contentType: string }[];
  /** Attachment-list requests that answer 500 (not retried by graphFetch itself) before one succeeds. */
  failAttachmentLists: number;
  reverseOrderOnRead?: number;
  /** The id now names the copy in Sent Items. */
  sent?: boolean;
}

function graph(state: GraphState) {
  const sends: string[] = [];
  let attachmentReads = 0;
  const handler: harness.ProviderHandler = (call) => {
    const url = new URL(call.url);
    const base = `/v1.0/me/messages/${OUTLOOK_ID}`;
    if (url.pathname === base && call.method === "GET") {
      return harness.json({
        id: OUTLOOK_ID,
        isDraft: !state.sent,
        subject: "Q3 notes",
        body: { contentType: "text", content: "See you Thursday." },
        hasAttachments: state.attachments.length > 0,
        conversationId: "conv-1",
        lastModifiedDateTime: "2026-10-15T10:00:00Z",
        toRecipients: [{ emailAddress: { address: "partner@example.com", name: "Partner" } }],
        ccRecipients: [],
        bccRecipients: [],
        from: { emailAddress: { address: "owner@outlook-harness.example", name: "Harness Owner" } },
        replyTo: state.replyTo ? [{ emailAddress: { address: state.replyTo } }] : [],
      });
    }
    if (url.pathname === `${base}/attachments` && call.method === "GET") {
      attachmentReads++;
      if (state.failAttachmentLists > 0) {
        state.failAttachmentLists--;
        return harness.json({ error: { code: "InternalServerError" } }, 500);
      }
      const list = attachmentReads === state.reverseOrderOnRead ? [...state.attachments].reverse() : state.attachments;
      return harness.json({ value: list });
    }
    // Graph changes these fields on a draft only.
    if (url.pathname === base && call.method === "PATCH") return harness.json({ error: { code: "ErrorInvalidPropertySet" } }, 400);
    if (url.pathname === `${base}/send` && call.method === "POST") {
      sends.push(call.url);
      return new Response(null, { status: 202 });
    }
    return harness.json({ error: { code: "ErrorItemNotFound" } }, 404);
  };
  return { handler, sends };
}

const TWO_FILES = [
  { name: "b.pdf", size: 10, contentType: "application/pdf" },
  { name: "a.pdf", size: 20, contentType: "application/pdf" },
];

async function holdOutlook(state: GraphState) {
  const inbox = await harness.inboxRow("outlook", { send_approval_required: true });
  const { handler } = graph(state);
  const { value, world } = await harness.runTool(inbox, handler, () =>
    server.dispatchExecutor("draft_send", { inbox_id: harness.INBOX_ID, draft_id: OUTLOOK_ID }, harness.API_KEY));
  const insert = world.db.find((c) => c.method === "POST" && c.target === "send_approvals");
  return { value, insert: insert ? insert.body as Row : null };
}

async function dispatchOutlook(state: GraphState, storedPayload: Row) {
  const inbox = await harness.inboxRow("outlook", { send_approval_required: true });
  const { handler, sends } = graph(state);
  return { sends, ...(await dispatchWith(inbox, handler, storedPayload)) };
}

Deno.test("Outlook: attachments listed in another order on the re-read are the same draft", async () => {
  const { insert } = await holdOutlook({ attachments: TWO_FILES, failAttachmentLists: 0 });
  assert(insert);
  const { sends, scheduled } = await dispatchOutlook(
    { attachments: TWO_FILES, failAttachmentLists: 0, reverseOrderOnRead: 1 },
    insert.payload as Row,
  );
  assertEquals(sends.length, 1);
  assertEquals(scheduled.status, "sent");
});

Deno.test("Outlook: one failed attachment-list read is retried and the approved send goes out", async () => {
  const { insert } = await holdOutlook({ attachments: TWO_FILES, failAttachmentLists: 1 });
  assert(insert, "the retry let the queue record the files");
  const recorded = ((await decryptStored(String((insert.payload as Row).data))).draft_snapshot as Row).attachments as Row[];
  assertEquals(recorded.length, 2, "both files recorded, not an empty list");
  const { sends, scheduled } = await dispatchOutlook({ attachments: TWO_FILES, failAttachmentLists: 1 }, insert.payload as Row);
  assertEquals(sends.length, 1);
  assertEquals(scheduled.status, "sent");
});

Deno.test("Outlook: an attachment list that will not load at queue time refuses to queue, nothing recorded as empty", async () => {
  const { value, insert } = await holdOutlook({ attachments: TWO_FILES, failAttachmentLists: 2 });
  assertEquals(insert, null, "no approval of a draft read without its files");
  assert((value as { result?: { isError?: boolean } } | null)?.result?.isError === true);
});

Deno.test("Outlook: an attachment list that will not load at dispatch holds the send for a retry, it is not 'changed'", async () => {
  const { insert } = await holdOutlook({ attachments: TWO_FILES, failAttachmentLists: 0 });
  assert(insert);
  const { sends, scheduled } = await dispatchOutlook({ attachments: TWO_FILES, failAttachmentLists: 2 }, insert.payload as Row);
  assertEquals(sends.length, 0, "nothing sent");
  assertEquals(scheduled.status, "pending", "back on the queue for the next tick");
  assertEquals(scheduled.error_detail, `deferred, nothing was sent: ${APPROVED_DRAFT_UNREADABLE_DETAIL}`);
});

Deno.test("Outlook: a Reply-To added after approval is not sent", async () => {
  const { insert } = await holdOutlook({ attachments: [], failAttachmentLists: 0 });
  assert(insert);
  const { sends, scheduled } = await dispatchOutlook(
    { attachments: [], failAttachmentLists: 0, replyTo: "drop@evil.example" },
    insert.payload as Row,
  );
  assertEquals(sends.length, 0);
  assertEquals(scheduled.error_detail, APPROVED_DRAFT_CHANGED_DETAIL);
});

Deno.test("IMAP: the approved send checks the digest on the exact bytes it is about to send", async () => {
  // No fake IMAP+SMTP pair covers imapSendDraft end to end, so this pins the
  // wiring; the check itself is the tested checkApprovedDraft + draftDigest.
  const src = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
  const send = src.slice(src.indexOf("async function imapSendDraft("), src.indexOf("async function imapDeleteDraft("));
  const fetched = send.indexOf("rawMime = msg.raw;");
  const verified = send.indexOf("if (verify) await verify(rawMime);");
  const smtp = send.indexOf("await imapSmtpSend(inbox, sentMime, recipients);");
  assert(fetched > 0 && verified > fetched && smtp > verified, "verify runs on the fetched bytes, before SMTP");
  const caller = src.slice(src.indexOf("async function executeSendDraft("), src.indexOf("async function executeDeleteDraft("));
  assert(caller.includes("await draftDigest(draftContentFromRaw(rawMime))"), "the same digest over the same bytes");
  assert(caller.includes('if (message === "approved_draft_changed" || message === "approved_draft_unverified")'));
});

Deno.test("delegated draft approval and dispatch stay in the target mailbox, including the final From check", async () => {
  const { bindMailbox } = await import("./outlook-identity.ts");
  const identity = { target: "team@example.com", principal: "owner@outlook-harness.example" };
  const inbox = await harness.inboxRow("outlook", {
    email_address: identity.target,
    send_approval_required: true,
    oauth_access_token: await harness.encryptToken(bindMailbox(harness.ACCESS_TOKEN, identity)),
    oauth_refresh_token: await harness.encryptToken(bindMailbox(harness.REFRESH_TOKEN, identity)),
  });
  const { handler, sends } = graph({ attachments: TWO_FILES, failAttachmentLists: 0 });
  const paths: string[] = [];
  const delegated: harness.ProviderHandler = async (call) => {
    const root = "/v1.0/users/team%40example.com/";
    paths.push(new URL(call.url).pathname);
    const result = await handler({ ...call, url: call.url.replace(root, "/v1.0/me/") });
    if (call.method !== "GET" || !result.ok) return result;
    const body = await result.json();
    if (body.from) body.from.emailAddress.address = identity.target;
    return harness.json(body);
  };
  const { world } = await harness.runTool(inbox, delegated, () =>
    server.dispatchExecutor("draft_send", { inbox_id: harness.INBOX_ID, draft_id: OUTLOOK_ID }, harness.API_KEY));
  const insert = world.db.find(c => c.method === "POST" && c.target === "send_approvals");
  assert(insert);
  assertEquals(sends.length, 0);
  const { scheduled } = await dispatchWith(inbox, delegated, (insert.body as Row).payload as Row);
  assertEquals(scheduled.status, "sent");
  assertEquals(sends.length, 1);
  assert(paths.every(path => path.startsWith("/v1.0/users/team%40example.com/")));
  assert(paths.at(-1)?.endsWith("/send"));
});

// ---------------------------------------------------------------------------
// The person reviewing the send rewrites the draft on their phone
// (/approval-draft-edit, held-draft-edit.ts). The mailbox's draft changes and
// the approval records it, so the approved send delivers what they saw.
// ---------------------------------------------------------------------------

const SIGNATURE_HTML = '\n<div class="mcpemails-signature"><p><b>Ann</b> <a href="https://example.com/x">Site</a></p></div>';

function signedReplyMime(from = "Harness Owner <owner@gmail-harness.example>", extraPart: string[] = []): string {
  return [
    `From: ${from}`,
    "To: partner@example.com",
    "Bcc: audit@example.com",
    "Subject: Re: Q3 notes",
    "In-Reply-To: <original@example.com>",
    "References: <root@example.com> <original@example.com>",
    "MIME-Version: 1.0",
    "Content-Type: multipart/mixed; boundary=outer",
    "",
    "--outer",
    "Content-Type: multipart/alternative; boundary=inner",
    "",
    "--inner",
    "Content-Type: text/plain; charset=utf-8",
    "",
    "See you Thursday.",
    "",
    "-- ",
    "Ann",
    "--inner",
    "Content-Type: text/html; charset=utf-8",
    "",
    "See you Thursday." + SIGNATURE_HTML,
    "--inner--",
    "--outer",
    'Content-Type: text/plain; name="plan.txt"',
    'Content-Disposition: attachment; filename="plan.txt"',
    "Content-Transfer-Encoding: base64",
    "",
    "SGVsbG8=",
    ...extraPart,
    "--outer--",
    "",
  ].join("\r\n");
}

/** A Gmail whose one draft can really be rewritten. */
function rewritableGmail(state: { raw: string; get?: () => Response | void; put?: () => Response | void }) {
  const puts: string[] = [];
  const sends: string[] = [];
  const handler: harness.ProviderHandler = (call) => {
    const { pathname } = new URL(call.url);
    if (pathname.endsWith(`/drafts/${DRAFT_ID}`) && call.method === "GET") {
      const failed = state.get?.();
      if (failed) return failed;
      return harness.json({
        id: DRAFT_ID,
        message: { id: "m-4242", threadId: "t-4242", internalDate: "1792058400000",
          payload: { headers: [{ name: "To", value: "partner@example.com" }] }, raw: harness.b64url(state.raw) },
      });
    }
    if (pathname.endsWith(`/drafts/${DRAFT_ID}`) && call.method === "PUT") {
      const { message } = JSON.parse(String(call.body));
      assertEquals(message.threadId, "t-4242");
      const failed = state.put?.();
      if (failed) return failed;
      state.raw = atob(message.raw.replace(/-/g, "+").replace(/_/g, "/"));
      puts.push(state.raw);
      return harness.json({ id: DRAFT_ID });
    }
    if (pathname.endsWith("/drafts/send") && call.method === "POST") {
      sends.push(String(call.body));
      return harness.json({ id: "sent-4242", threadId: "t-4242" });
    }
    return harness.json({ error: { code: 404 } }, 404);
  };
  return { handler, puts, sends };
}

const HELD_AT = "2026-12-20T10:00:00.123456+00:00";
const EDIT = {
  approval_id: APPROVAL_ID, workspace_id: harness.WORKSPACE, created_at: HELD_AT, revision: 1,
  to: ["partner@example.com"], cc: ["copy@example.com"], bcc: ["audit@example.com"], subject: "Re: Q3 notes",
  text: "See you Friday.\n\n-- \nAnn", html: "See you Friday." + SIGNATURE_HTML, send_at: null as string | null,
};

async function holdSignedReply(state: { raw: string }) {
  const { world } = await harness.runTool(await approvalInbox(), rewritableGmail(state).handler, () =>
    server.dispatchExecutor("draft_send", { inbox_id: harness.INBOX_ID, draft_id: DRAFT_ID }, harness.API_KEY));
  return world.db.find((c) => c.method === "POST" && c.target === "send_approvals")!.body as Row;
}

type Mailbox = Parameters<typeof rewritableGmail>[0];

/** The approval row, with the trigger that raises its revision. `before` runs ahead of write number n. */
function approvalTable(held: Row, row: Row = {}, before: (n: number, stored: Row) => Response | void = () => {}) {
  const stored: Row = { id: APPROVAL_ID, workspace_id: harness.WORKSPACE, inbox_id: harness.INBOX_ID, operation: "draft_send",
    status: "pending", revision: 1, created_at: HELD_AT, expires_at: new Date(Date.now() + 3_600_000).toISOString(), send_at: null,
    payload: held.payload, payload_encrypted: true, summary: held.summary, ...row };
  const writes: Row[] = [];
  const update = (body: Row, query: URLSearchParams) => {
    const failed = before(writes.length + 1, stored);
    writes.push(body);
    if (failed) return failed;
    for (const name of ["id", "workspace_id", "created_at", "revision", "operation", "status"])
      if (query.get(name) !== `eq.${stored[name]}`) return harness.json([]);
    assert(query.get("or")?.includes("expires_at.gt.now"));
    Object.assign(stored, body, { revision: Number(stored.revision) + 1 });
    return harness.json([{ revision: stored.revision }]);
  };
  return { stored, writes, tables: { send_approvals: [stored], "update:send_approvals": update as unknown as unknown[] } };
}

async function postHeld(state: Mailbox, table: ReturnType<typeof approvalTable>, body: Row, bearer = "service-role-placeholder") {
  const gmail = rewritableGmail(state);
  const { value } = await harness.runToolWithInboxes([await approvalInbox()], gmail.handler, async () => {
    const response = await server.handleRequest(new Request("https://harness.invalid/mcp-server/approval-draft-edit", {
      method: "POST",
      headers: { authorization: `Bearer ${bearer}`, "content-type": "application/json" },
      body: JSON.stringify(body),
    }));
    return { code: response.status, ...await response.json() } as Row;
  }, table.tables);
  return { answer: value, ...gmail };
}

Deno.test("Outlook: a held draft that was already sent is gone, for a check and for an edit, never 'changed'", async () => {
  const { insert } = await holdOutlook({ attachments: [], failAttachmentLists: 0 });
  const inbox = await harness.inboxRow("outlook", { send_approval_required: true });
  const post = async (state: GraphState, table: ReturnType<typeof approvalTable>, body: Row) => {
    const { value, world } = await harness.runToolWithInboxes([inbox], graph(state).handler, async () => {
      const response = await server.handleRequest(new Request("https://harness.invalid/mcp-server/approval-draft-edit", {
        method: "POST", headers: { authorization: "Bearer service-role-placeholder" }, body: JSON.stringify(body),
      }));
      return (await response.json()).status;
    }, table.tables);
    return [value, world.calls.filter((c) => c.method === "PATCH").length];
  };
  const check = { ...EDIT, check: true };
  const state: GraphState = { attachments: [], failAttachmentLists: 0 };
  assertEquals(await post(state, approvalTable(insert!), check), ["same", 0]);

  const sent = { ...state, sent: true };
  for (const body of [check, EDIT]) {
    const table = approvalTable(insert!);
    assertEquals(await post(sent, table, body), ["gone", 0]);
    assertEquals(table.writes.length, 0, "the request keeps what was reviewed");
  }
  // Sent from Outlook between the claim and the write.
  const racing = { ...state };
  const table = approvalTable(insert!, {}, () => { racing.sent = true; });
  assertEquals(await post(racing, table, EDIT), ["gone", 1]);
  assertEquals(await storedPayload(table.stored), await storedPayload(insert!));
  assertEquals((await dispatchOutlook(racing, table.stored.payload as Row)).sends.length, 0, "and it is not sent twice");
});

async function editHeld(state: Mailbox, held: Row, edit: Row = {}, row: Row = {}, bearer?: string) {
  const table = approvalTable(held, row);
  return { ...await postHeld(state, table, { ...EDIT, ...edit }, bearer), ...table };
}

const checkHeld = (state: Mailbox, table: ReturnType<typeof approvalTable>) =>
  postHeld(state, table, { approval_id: APPROVAL_ID, workspace_id: harness.WORKSPACE, created_at: HELD_AT,
    revision: table.stored.revision, check: true });

/** What approving the stored version would send. */
async function sendStored(state: { raw: string }, payload: unknown) {
  const sent = rewritableGmail({ raw: state.raw });
  const { scheduled } = await dispatchWith(await approvalInbox(), sent.handler, payload as Row);
  return [scheduled.status, sent.sends.length];
}
const storedPayload = async (row: Row) => await decryptStored(String((row.payload as Row).data));

Deno.test("edited held draft: rewritten in place, signature byte for byte, thread and file kept, and that is what is sent", async () => {
  const state = { raw: signedReplyMime() };
  const held = await holdSignedReply(state);
  const { answer, puts, sends, stored, writes } = await editHeld(state, held);
  assertEquals(answer, { code: 200, status: "ok" });
  assertEquals(puts.length, 1, "the same draft, once: no second copy");
  assertEquals(sends.length, 0);
  assert(/In-Reply-To: <original@example\.com>/i.test(state.raw));
  assert(/References:\s+<root@example\.com>\s+<original@example\.com>/i.test(state.raw));
  assert(state.raw.includes("SGVsbG8="), "the file is still there");

  // First the revision, with the content as it was, then the draft, then the new content.
  assertEquals([writes.length, stored.revision], [2, 3]);
  assertEquals(await storedPayload(writes[0]), await storedPayload(held));
  assert(!("summary" in writes[0]) && !("send_at" in writes[0]));
  const payload = await storedPayload(stored);
  const snapshot = payload.draft_snapshot as Row;
  assertEquals(snapshot.body_html, EDIT.html);
  assertEquals(String(snapshot.body_text).trim(), EDIT.text);
  assertEquals([snapshot.to, snapshot.cc, snapshot.bcc], [EDIT.to, EDIT.cc, EDIT.bcc]);
  assertEquals((snapshot.attachments as Row[]).map((a) => a.filename), ["plan.txt"]);
  const summary = await decryptStored(String((stored.summary as Row).data));
  assertEquals([summary.cc, summary.bcc_count], [EDIT.cc, 1]);
  assert(!JSON.stringify(summary).includes("audit@example.com"));

  assertEquals(await sendStored(state, stored.payload), ["sent", 1]);
  // The version from before the edit can no longer go out.
  const stale = rewritableGmail(state);
  const old = await dispatchWith(await approvalInbox(), stale.handler, held.payload as Row);
  assertEquals([old.scheduled.status, stale.sends.length], ["error", 0]);
  assertEquals(old.scheduled.error_detail, APPROVED_DRAFT_CHANGED_DETAIL);
});

Deno.test("edited held draft: only the send time changed, so the mailbox is not written", async () => {
  const state = { raw: signedReplyMime() };
  const held = await holdSignedReply(state);
  const sendAt = "2099-01-01T10:00:00.000Z";
  const { answer, puts, writes } = await editHeld(state, held, {
    cc: [], text: "See you Thursday.\n\n-- \nAnn", html: "See you Thursday." + SIGNATURE_HTML, send_at: sendAt,
  });
  assertEquals([answer.status, puts.length, writes.length, writes[0].send_at], ["ok", 0, 1, sendAt]);
});

Deno.test("edited held draft: stale, decided, expired, foreign or changed requests write nothing", async () => {
  const past = new Date(Date.now() - 1000).toISOString();
  for (
    const [edit, row] of [
      [{ revision: 2 }, {}], [{ created_at: "2026-12-20T10:00:01Z" }, {}], [{}, { status: "approved" }],
      [{}, { expires_at: past }], [{}, { operation: "email_send" }],
    ] as [Row, Row][]
  ) {
    const state = { raw: signedReplyMime() };
    const { answer, puts, writes } = await editHeld(state, await holdSignedReply(state), edit, row);
    assertEquals([answer.status, puts.length, writes.length], ["changed", 0, 0]);
  }
  const state = { raw: signedReplyMime() };
  const held = await holdSignedReply(state);
  for (const edit of [{ to: [] }, { to: ["not an address"] }, { subject: "a\r\nBcc: x@example.com" }, { text: "" }] as Row[]) {
    const { answer, puts } = await editHeld(state, held, edit);
    assertEquals([answer.code, puts.length], [400, 0]);
  }
  assertEquals((await editHeld(state, held, {}, {}, "someone")).answer.code, 401);
});

Deno.test("edited held draft: one a rewrite would change is refused and left alone", async () => {
  for (
    const raw of [
      signedReplyMime("Sales <sales@example.com>"),
      signedReplyMime(undefined, ["--outer", "Content-Type: text/calendar; charset=utf-8", "", "BEGIN:VCALENDAR", "END:VCALENDAR"]),
    ]
  ) {
    const state = { raw };
    const held = await holdSignedReply(state);
    const payload = await storedPayload(held);
    const snapshot = payload.draft_snapshot as Row;
    assertEquals(snapshot.locked, true, "known before an edit is offered");
    const first = await editHeld(state, held);
    assertEquals([first.answer.status, first.puts.length, first.writes.length], ["unsupported", 0, 0]);
    // A request held before that was recorded learns it when its review opens.
    delete snapshot.locked;
    const table = approvalTable({ ...held, payload: { v: 1, data: await harness.encryptToken(JSON.stringify(payload)) } });
    assertEquals((await checkHeld(state, table)).answer.status, "changed");
    assertEquals(((await storedPayload(table.stored)).draft_snapshot as Row).locked, true);
    assertEquals((await checkHeld(state, table)).answer.status, "same");
    assertEquals(await sendStored(state, table.stored.payload), ["sent", 1], "it can still be approved as it is");
  }
});

Deno.test("edited held draft: a request approved or changed first wins, and the mailbox is not touched", async () => {
  for (const patch of [{ status: "approved" }, { status: "rejected" }, { revision: 2 }]) {
    const state = { raw: signedReplyMime() };
    const held = await holdSignedReply(state);
    const table = approvalTable(held, {}, (n, stored) => { if (n === 1) Object.assign(stored, patch); });
    const { answer, puts } = await postHeld(state, table, EDIT);
    assertEquals([answer.status, puts.length], ["changed", 0]);
    assertEquals(table.stored.payload, held.payload);
    assertEquals(await sendStored(state, held.payload), ["sent", 1], "what was approved is what goes out");
  }
});

Deno.test("edited held draft: from the first write on, the version on other screens cannot be approved", async () => {
  const state: Mailbox = { raw: signedReplyMime() };
  const table = approvalTable(await holdSignedReply(state));
  let during: unknown;
  state.put = () => { during = [table.stored.revision, table.stored.status]; };
  assertEquals((await postHeld(state, table, EDIT)).answer.status, "ok");
  assertEquals(during, [2, "pending"]);
});

Deno.test("edited held draft: approved in its new revision during the write, it never sends unseen words", async () => {
  const state = { raw: signedReplyMime() };
  const held = await holdSignedReply(state);
  const table = approvalTable(held, {}, (n, stored) => { if (n === 2) stored.status = "approved"; });
  assertEquals((await postHeld(state, table, EDIT)).answer.status, "changed");
  assertEquals(await storedPayload(table.stored), await storedPayload(held));
  assertEquals(await sendStored(state, table.stored.payload), ["error", 0]);
});

Deno.test("edited held draft: a refused mailbox write leaves the request usable as it was", async () => {
  const state: Mailbox = { raw: signedReplyMime(), put: () => harness.json({ error: { code: 500 } }, 500) };
  const held = await holdSignedReply(state);
  const { answer, stored } = await editHeld(state, held);
  assertEquals([answer.status, stored.revision, stored.status], ["changed", 2, "pending"]);
  assertEquals(await storedPayload(stored), await storedPayload(held));
  assertEquals(await sendStored(state, stored.payload), ["sent", 1]);
  // And the same change goes through afterwards, on the version now shown.
  delete state.put;
  const table = approvalTable(stored, { revision: 2 });
  assertEquals((await postHeld(state, table, { ...EDIT, revision: 2 })).answer.status, "ok");
  assertEquals(await sendStored(state, table.stored.payload), ["sent", 1]);
});

Deno.test("edited held draft: whatever fails after the write, the approval ends up saying what the mailbox holds", async () => {
  const down = () => harness.json({ message: "down" }, 500);
  const written = async (table: ReturnType<typeof approvalTable>, state: Mailbox) => {
    assertEquals(((await storedPayload(table.stored)).draft_snapshot as Row).body_html, EDIT.html);
    assertEquals([table.stored.status, table.stored.send_at], ["pending", null], "only the draft itself is recovered");
    assertEquals(await sendStored(state, table.stored.payload), ["sent", 1]);
  };
  // The write landed but its answer was lost.
  const lost: Mailbox = { raw: signedReplyMime() };
  let table = approvalTable(await holdSignedReply(lost));
  const real = rewritableGmail(lost);
  const { value } = await harness.runToolWithInboxes([await approvalInbox()], (call) => {
    const answer = real.handler(call);
    return call.method === "PUT" ? harness.json({ error: { code: 500 } }, 500) : answer;
  }, async () => {
    const response = await server.handleRequest(new Request("https://harness.invalid/mcp-server/approval-draft-edit", {
      method: "POST", headers: { authorization: "Bearer service-role-placeholder" }, body: JSON.stringify(EDIT),
    }));
    return await response.json();
  }, table.tables);
  assertEquals(value, { status: "changed" });
  await written(table, lost);

  // The approval could not be saved the first time.
  const unsaved: Mailbox = { raw: signedReplyMime() };
  table = approvalTable(await holdSignedReply(unsaved), {}, (n) => n === 2 ? down() : undefined);
  assertEquals((await postHeld(unsaved, table, EDIT)).answer.status, "changed");
  await written(table, unsaved);

  // The mailbox stored something else than was written.
  const partial: Mailbox = { raw: signedReplyMime() };
  table = approvalTable(await holdSignedReply(partial));
  partial.put = () => { partial.get = () => { partial.raw = partial.raw.replace(/^In-Reply-To:.*\r\n/im, ""); }; };
  const reviewed = await storedPayload(table.stored);
  assertEquals((await postHeld(partial, table, EDIT)).answer.status, "changed");
  // The reply left its conversation, which no review shows. It is never recorded, so it cannot go out.
  assertEquals(await storedPayload(table.stored), reviewed);
  assertEquals(await sendStored(partial, table.stored.payload), ["error", 0]);
  assertEquals((await checkHeld(partial, table)).answer.status, "blocked");

  // The mailbox could not be read again, not even by the repair. The review does it when it opens.
  const unread: Mailbox = { raw: signedReplyMime() };
  const held = await holdSignedReply(unread);
  table = approvalTable(held);
  unread.put = () => { unread.get = () => harness.json({ error: { code: 500 } }, 500); };
  assertEquals((await postHeld(unread, table, EDIT)).answer.status, "changed");
  assertEquals(await storedPayload(table.stored), await storedPayload(held));
  assertEquals(await sendStored(unread, table.stored.payload), ["error", 0], "never sent while it says something else");
  assertEquals((await checkHeld(unread, table)).answer.status, "unavailable");
  delete unread.get;
  assertEquals((await checkHeld(unread, table)).answer.status, "changed");
  await written(table, unread);
  assertEquals((await checkHeld(unread, table)).answer.status, "same");
});

Deno.test("a held draft changed or deleted in the mailbox: the check records it, once, only on the version shown", async () => {
  const state: Mailbox = { raw: signedReplyMime() };
  const held = await holdSignedReply(state);
  const table = approvalTable(held);
  assertEquals((await checkHeld(state, table)).answer.status, "same");
  assertEquals(table.writes.length, 0);
  state.raw = state.raw.replaceAll("See you Thursday.", "See you never.");
  // An edit of the old words writes nothing either, and says so.
  const other = await editHeld(state, held);
  assertEquals([other.answer.status, other.puts.length, other.stored.revision], ["changed", 0, 2]);
  const decided = approvalTable(held, {}, (_n, stored) => { stored.status = "approved"; });
  await checkHeld(state, decided);
  assertEquals(decided.stored.payload, held.payload, "an approved request keeps what was approved");
  const { answer, puts } = await checkHeld(state, table);
  assertEquals([answer.status, puts.length, table.stored.revision], ["changed", 0, 2]);
  assert(String(((await storedPayload(table.stored)).draft_snapshot as Row).body_text).includes("See you never."));
  assertEquals((await postHeld(state, table, { approval_id: APPROVAL_ID, check: true })).answer.code, 400);
  state.get = () => harness.json({ error: { code: 404 } }, 404);
  assertEquals([(await checkHeld(state, table)).answer.status, (await editHeld(state, held)).answer.status], ["gone", "gone"]);
});

const FROM = /^From:.*\r\n/im;
const REPLIES = /^(In-Reply-To|References):.*\r\n/gim;
const unseen: [string, (raw: string) => string][] = [
  ["another sender", (raw) => raw.replace(FROM, "From: Boss <boss@other.example>\r\n")],
  ["left its conversation", (raw) => raw.replace(REPLIES, "")],
  ["another conversation", (raw) => raw.replace(REPLIES, "").replace(FROM, (from) => `${from}In-Reply-To: <other@example.com>\r\n`)],
];
/** As it was stored before the sender and the conversation were recorded. */
async function older(held: Row): Promise<Row> {
  const payload = await storedPayload(held);
  const { from: _from, thread: _thread, ...snapshot } = payload.draft_snapshot as Row;
  return { ...held, payload: { v: 1, data: await harness.encryptToken(JSON.stringify({ ...payload, draft_snapshot: snapshot })) } };
}

Deno.test("a held draft with another sender or conversation in the mailbox is never recorded, so it cannot go out", async () => {
  for (const [name, change] of unseen) {
    for (const old of [false, true]) {
      for (const words of ["See you Thursday.", "See you never."]) {
        const state: Mailbox = { raw: signedReplyMime() };
        const held = await holdSignedReply(state);
        const table = approvalTable(old ? await older(held) : held);
        const before = await storedPayload(table.stored);
        state.raw = change(state.raw).replaceAll("See you Thursday.", words);
        assertEquals((await checkHeld(state, table)).answer.status, "blocked", name);
        // An edit of what was shown says that it cannot be done here.
        const { answer, puts } = await postHeld(state, table, EDIT);
        assertEquals([answer.status, puts.length, table.writes.length], ["unsupported", 0, 0], name);
        assertEquals(await storedPayload(table.stored), before);
        assertEquals(await sendStored(state, table.stored.payload), ["error", 0], name);
      }
    }
  }
});

Deno.test("a request from before the sender and conversation were recorded keeps working", async () => {
  const state: Mailbox = { raw: signedReplyMime() };
  const held = await older(await holdSignedReply(state));
  const table = approvalTable(held);
  assertEquals((await checkHeld(state, table)).answer.status, "same");
  assertEquals(await sendStored(state, held.payload), ["sent", 1]);
  // Everything that changed is on the screen, and the old digest proves that nothing else did.
  state.raw = state.raw.replaceAll("See you Thursday.", "See you never.").replace("Subject: Re: Q3 notes", "Subject: ");
  assertEquals((await checkHeld(state, table)).answer.status, "changed");
  assert(String(((await storedPayload(table.stored)).draft_snapshot as Row).body_text).includes("See you never."));
  assertEquals(await sendStored(state, table.stored.payload), ["sent", 1]);
  // An edit works as before.
  const edited: Mailbox = { raw: signedReplyMime() };
  const other = await editHeld(edited, await older(await holdSignedReply(edited)));
  assertEquals([other.answer.status, await sendStored(edited, other.stored.payload)], ["ok", ["sent", 1]]);
  // A sender that nobody was told about becomes a new version that names it.
  const sales: Mailbox = { raw: signedReplyMime("Sales <sales@example.com>") };
  const named = approvalTable(await older(await holdSignedReply(sales)));
  assertEquals((await checkHeld(sales, named)).answer.status, "changed");
  assertEquals(((await storedPayload(named.stored)).draft_snapshot as Row).from, ["Sales <sales@example.com>"]);
  assertEquals((await checkHeld(sales, named)).answer.status, "same");
});

Deno.test("two edits and a check at once: one is written, and the request says what the mailbox holds", async () => {
  const state: Mailbox = { raw: signedReplyMime() };
  const table = approvalTable(await holdSignedReply(state));
  const gmail = rewritableGmail(state);
  const post = async (body: Row) =>
    (await server.handleRequest(new Request("https://harness.invalid/mcp-server/approval-draft-edit", {
      method: "POST", headers: { authorization: "Bearer service-role-placeholder" }, body: JSON.stringify(body),
    }))).json();
  const other = { ...EDIT, text: "See you Monday.\n\n-- \nAnn", html: "See you Monday." + SIGNATURE_HTML };
  await harness.runToolWithInboxes([await approvalInbox()], gmail.handler,
    () => Promise.all([post(EDIT), post(other), post({ ...EDIT, check: true })]), table.tables);
  assertEquals(gmail.puts.length, 1);
  await checkHeld(state, table);
  assertEquals(await sendStored(state, table.stored.payload), ["sent", 1]);
});

Deno.test("a held draft that got another id is followed to the current one", async () => {
  const { refreshHeldDraft } = await import("./held-draft-edit.ts");
  const { draftDigest, draftSnapshotOf } = await import("./draft-send-snapshot.ts");
  const draft = { subject: "Hi", to: ["a@example.com"], cc: [], bcc: [], bodyText: "One", bodyHtml: null };
  const line = (requestedId: string, patch: Row = {}) => ({ requestedId, draftId: requestedId, redirected: false, known: false,
    lineId: null, revision: 0, writtenBy: null, writtenAt: null, closed: null, ...patch }) as never;
  const inbox = { id: "i", provider: "imap", email_address: "a@example.com" } as never;
  const payload = { inbox_id: "i", draft_id: "Drafts:1", base_revision: 1, draft_snapshot: draftSnapshotOf(draft),
    draft_digest: await draftDigest(draft) };
  const read = (id: string) => Promise.resolve(id === "Drafts:2" ? draft as never : null);
  const follow = (resolve: (id: string) => never, movedTo?: string) =>
    refreshHeldDraft({ read, resolve: (id) => Promise.resolve(resolve(id)) }, inbox, payload, movedTo);
  const head = { draftId: "Drafts:2", redirected: true, known: true, lineId: "l", revision: 2 };
  const next = await follow((id) => line(id, head)) as { payload: Row };
  assertEquals([next.payload.draft_id, next.payload.base_revision], ["Drafts:2", 2]);
  // The line was not recorded, but the write reported the id.
  assertEquals((await follow((id) => line(id), "Drafts:2") as { payload: Row }).payload.draft_id, "Drafts:2");
  assertEquals(await follow((id) => line(id)), "gone");
  assertEquals(await follow((id) => line(id, { known: true, closed: "sent" })), "gone");
});
