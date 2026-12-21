import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test, { type TestContext } from 'node:test';
import { defaults, type Settings } from './policy.ts';
import { access, countSelected, open, pause, scanProgress, seal, used, type Collector, type Db, type Document, type Payload } from './store.ts';
import { runCollector, sendDocument } from './worker.ts';
import type { InvoiceCandidate } from './engine.ts';

const workspace = 'test-workspace';
const user = 'test-operator';
const a = '00000000-0000-4000-8000-000000000001';
const b = '00000000-0000-4000-8000-000000000002';
const start = '2026-12-11T12:00:00.000Z';
const checkpoint = '2026-12-11T11:45:00.000Z';
const email = { type: 'email', value: 'books@example.test' } as const;
const drive = { type: 'google_drive', value: 'Invoices' } as const;
const invoice: InvoiceCandidate = {
  messageId: 'message', attachmentId: '1', filename: 'invoice.pdf', contentType: 'application/pdf',
  sender: 'supplier@example.test', date: checkpoint, hash: 'a'.repeat(64),
  number: 'INV-123', amount: '14.00', currency: 'EUR', issueDate: '2026-12-11',
  kind: 'invoice', confident: true, reason: 'matched',
};

type Row = Record<string, unknown>;

// A tiny in-memory PostgREST adapter. Never hand a mutable row reference to
// the worker: the revision it leased must survive a concurrent pause.
class Query {
  rows: Row[];
  filters: ((row: Row) => boolean)[] = [];
  patch?: Row;
  max = Infinity;
  constructor(rows: Row[]) { this.rows = rows; }
  select() { return this; }
  order() { return this; } // Inserts are already chronological.
  limit(n: number) { this.max = n; return this; }
  eq(k: string, v: unknown) { this.filters.push(row => row[k] === v); return this; }
  in(k: string, values: unknown[]) { this.filters.push(row => values.includes(row[k])); return this; }
  is(k: string, v: null) { return this.eq(k, v); }
  neq(k: string, v: unknown) { this.filters.push(row => row[k] !== v); return this; }
  lte(k: string, v: string) { this.filters.push(row => row[k] != null && String(row[k]) <= v); return this; }
  gte(k: string, v: string) { this.filters.push(row => row[k] != null && String(row[k]) >= v); return this; }
  update(patch: Row) { this.patch = patch; return this; }
  insert(row: Row) {
    if (row.source_key && this.rows.some(r => r.source_key === row.source_key && r.fingerprint === row.fingerprint))
      return { error: { code: '23505' } };
    const now = new Date().toISOString();
    this.rows.push({ id: String(this.rows.length), created_at: now, updated_at: now, ...structuredClone(row) });
    return { data: null, error: null };
  }
  execute() {
    const matches = this.rows.filter(row => this.filters.every(filter => filter(row))).slice(0, this.max);
    if (this.patch) for (const row of matches) Object.assign(row, structuredClone(this.patch));
    return structuredClone(matches);
  }
  maybeSingle() {
    const rows = this.execute();
    assert.ok(rows.length <= 1);
    return { data: rows[0] ?? null, error: null };
  }
  then(resolve: (value: { data: Row[]; count: number; error: null }) => void) {
    const data = this.execute();
    resolve({ data, count: data.length, error: null });
  }
}

type Scan = { inboxId: string; scan: { since: string; until: string; cursor?: string } };
type Delivery = { inboxId: string; destination: { type: string }; expectedStorage?: string; revision: string; manual: boolean };

function fixture(t: TestContext, options: Partial<Settings> = {}) {
  const env = process.env;
  process.env = { ...env, ENCRYPTION_KEY: randomBytes(32).toString('hex'),
    NEXT_PUBLIC_SUPABASE_URL: 'https://example.invalid', SUPABASE_SERVICE_ROLE_KEY: 'mock' };
  t.after(() => { process.env = env; });
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse(start) });
  const settings = { ...defaults, inboxIds: [a], enabled: true, company: 'Test AS',
    mode: 'automatic', destinations: [email], trustedSenders: [invoice.sender], ...options };
  const identity = { workspace_id: workspace, user_id: user };
  const row = {
    ...identity, enabled: true, checkpoint, next_run: start, lease_until: checkpoint,
    revision: 'rev-1', config_version: 'version-1', job: null,
    config: seal(workspace, { settings, verified: [email.value], storage: { google_drive: 'drive:account@example.test' } }),
  } as Collector;
  const docs: Document[] = [];
  const events: Row[] = [];
  const tables: Record<string, Row[]> = {
    workspace_members: [{ ...identity, role: 'admin' }],
    inboxes: [a, b].map(id => ({ workspace_id: workspace, id, status: 'active', deleted_at: null, parked_at: null })),
    cloud_storage_connections: [{ ...identity, provider: drive.type, id: 'drive', account_email: 'account@example.test', status: 'active' }],
    invoice_collectors: [row], invoice_documents: docs, invoice_events: events,
  };
  const permissions = { plan: 'business', visible: [a, b] };
  const db = {
    from: (name: string) => new Query(tables[name]),
    rpc: (name: string) => ({ data: name === 'invoice_plan' ? permissions.plan : permissions.visible, error: null }),
  } as unknown as Db;
  const scans: Scan[] = [];
  const deliveries: Delivery[] = [];
  const provider: {
    scan: (req: Scan) => Promise<{ items: InvoiceCandidate[]; cursor?: string; scannedMessages?: number; dismissedPortalIds?: string[] }>;
    deliver: (req: Delivery) => Promise<number>;
  } = { scan: async () => ({ items: [invoice] }), deliver: async () => 204 };
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, 'https://example.invalid/functions/v1/mcp-server/invoice-collection');
    const body = JSON.parse(String(init.body));
    if (body.operation === 'scan') {
      scans.push(body);
      return Response.json({ cursor: null, ...await provider.scan(body) });
    }
    assert.equal(body.operation, 'deliver');
    deliveries.push(body);
    return new Response(null, { status: await provider.deliver(body) });
  });
  async function context() {
    const ctx = await access(db, workspace, user);
    assert.ok(ctx);
    return ctx;
  }
  return { row, docs, events, scans, deliveries, provider, permissions, tables, context,
    run: () => runCollector(db, workspace) };
}

test('scheduled pages share a watermark, deduplicate across inboxes, and review changed bytes', async t => {
  const f = fixture(t, { inboxIds: [a, b] });
  f.provider.scan = async ({ inboxId, scan }) => inboxId === a
    ? scan.cursor ? { items: [invoice] } : { items: [invoice], cursor: 'page-2' }
    : { items: [invoice, { ...invoice, messageId: 'replacement', hash: 'b'.repeat(64) }] };
  await Promise.all([f.run(), f.run()]);
  assert.deepEqual(f.scans.map(s => [s.inboxId, s.scan.cursor]), [[a, undefined], [a, 'page-2'], [b, undefined]]);
  assert.ok(f.scans.every(s => s.scan.since === checkpoint && s.scan.until === start));
  assert.equal(f.row.checkpoint, start);
  assert.equal(f.row.job, null);
  assert.deepEqual(f.docs.map(d => [d.inbox_id, d.status, d.counted]), [
    [a, 'sent', true], [b, 'duplicate', false], [b, 'review', false],
  ]);
  assert.equal(f.docs[2].reason, 'possible_duplicate');
  assert.deepEqual(f.deliveries.map(d => [d.inboxId, d.revision, d.manual]), [[a, 'rev-1', false]]);
  await f.run();
  assert.equal(f.scans.length, 3);
  t.mock.timers.tick(900_000);
  await f.run();
  assert.equal(f.scans[3].scan.since, start);
  assert.equal(f.docs.length, 3);
  assert.equal(f.deliveries.length, 1);
});

test('weekly collection queues until Monday UTC, including when the next scan is empty', async t => {
  const f = fixture(t, { frequency: 'weekly' });
  await f.run();
  const monday = '2026-12-14T00:00:00.000Z';
  assert.equal(f.docs[0].deliver_after, monday);
  assert.equal(f.docs[0].status, 'ready');
  assert.equal(f.deliveries.length, 0);
  f.provider.scan = async () => ({ items: [] });
  t.mock.timers.tick(Date.parse(monday) - Date.parse(start));
  await f.run();
  assert.equal(f.docs[0].status, 'sent');
  assert.equal(f.deliveries.length, 1);
});

test('pause while scanning invalidates the lease revision and prevents old deliveries on resume', async t => {
  const f = fixture(t);
  f.provider.scan = async () => {
    await pause(await f.context(), structuredClone(f.row));
    return { items: [invoice] };
  };
  await f.run();
  assert.equal(f.row.enabled, false);
  assert.notEqual(f.row.revision, 'rev-1');
  assert.equal(f.row.next_run, null);
  assert.equal(f.row.checkpoint, checkpoint);
  assert.equal(f.row.job, null);
  f.provider.scan = async () => ({ items: [] });
  Object.assign(f.row, { enabled: true, next_run: start });
  await f.run();
  assert.equal(f.scans.length, 2);
  assert.equal(f.deliveries.length, 0);
});

test('revoked visibility, downgraded plans and disconnected or replaced storage stop queued sends', async t => {
  for (const revoke of ['visibility', 'plan', 'connection', 'account']) {
    await t.test(revoke, async sub => {
      const f = fixture(sub, { frequency: 'weekly', destinations: [drive] });
      await f.run();
      assert.equal(f.docs[0].status, 'ready');
      if (revoke === 'visibility') f.permissions.visible = [];
      if (revoke === 'plan') f.permissions.plan = 'free';
      if (revoke === 'connection') f.tables.cloud_storage_connections.length = 0;
      if (revoke === 'account') f.tables.cloud_storage_connections[0].account_email = 'replacement@example.test';
      sub.mock.timers.tick(3 * 86400000);
      await f.run();
      assert.equal(f.row.error_code, 'access_changed');
      assert.equal(f.scans.length, 1);
      assert.equal(f.deliveries.length, 0);
    });
  }
});

test('provider revocation after scan marks delivery failed and never automatically replays it', async t => {
  const f = fixture(t);
  f.provider.deliver = async () => 403;
  await f.run();
  assert.equal(f.docs[0].status, 'failed');
  assert.equal(f.docs[0].auto_revision, null);
  assert.equal(f.row.error_code, 'delivery_failed');
  t.mock.timers.tick(900_000);
  await f.run();
  assert.equal(f.deliveries.length, 1);
  assert.equal(f.events.filter(e => e.event === 'delivery_error').length, 1);
});

test('cloud failure after successful email retries only the missing destination on explicit approval', async t => {
  const f = fixture(t, { destinations: [email, drive] });
  f.provider.deliver = async req => req.destination.type === drive.type ? 503 : 204;
  await f.run();
  const [doc] = f.docs;
  assert.equal(doc.status, 'failed');
  assert.deepEqual(open<Payload>(workspace, doc.payload).delivered, [JSON.stringify(email)]);
  assert.equal(f.deliveries[1].expectedStorage, 'drive:account@example.test');
  f.provider.deliver = async () => 204;
  const stale = structuredClone(doc);
  const ctx = await f.context();
  assert.equal(await sendDocument(ctx, f.row, stale, true), true);
  assert.equal(await sendDocument(ctx, f.row, stale, true), false);
  assert.equal(doc.status, 'sent');
  assert.deepEqual(f.deliveries.map(d => [d.destination.type, d.manual]), [
    ['email', false], ['google_drive', false], ['google_drive', true],
  ]);
});

test('revision changes between destinations stop the rest of a partial delivery', async t => {
  const f = fixture(t, { destinations: [email, drive] });
  f.provider.deliver = async () => {
    await pause(await f.context(), structuredClone(f.row));
    return 204;
  };
  await f.run();
  assert.equal(f.row.enabled, false);
  assert.deepEqual(f.deliveries.map(d => d.destination.type), ['email']);
  assert.equal(f.docs[0].status, 'failed');
  assert.deepEqual(open<Payload>(workspace, f.docs[0].payload).delivered, [JSON.stringify(email)]);
});

test('manual preview neither advances scheduled progress nor enqueues a delivery', async t => {
  const f = fixture(t);
  f.row.job = seal(workspace, {
    inboxIds: [a], preview: true, company: 'Test AS', since: '2026-12-01T00:00:00.000Z', until: start,
  });
  await f.run();
  assert.equal(f.docs[0].reason, 'preview');
  assert.equal(f.docs[0].auto_revision, null);
  assert.equal(f.row.checkpoint, checkpoint);
  assert.equal(f.row.job, null);
  await f.run();
  assert.equal(f.scans[1].scan.since, checkpoint);
  assert.equal(f.docs.length, 1);
  assert.equal(f.deliveries.length, 0);
});

test('an interrupted page resumes at the saved cursor without advancing its original end time', async t => {
  const f = fixture(t, { mode: 'review' });
  f.provider.scan = async ({ scan }) => {
    if (scan.cursor) return { items: [] };
    t.mock.timers.tick(170_000);
    return { items: [invoice], cursor: 'page-2', scannedMessages: 41 };
  };
  await f.run();
  assert.equal(f.row.checkpoint, checkpoint);
  assert.ok(f.row.job);
  assert.deepEqual(scanProgress(f.row), { scanned: 41, total: null });
  assert.equal(f.scans.length, 1);
  await f.run();
  assert.equal(f.scans[1].scan.cursor, 'page-2');
  assert.equal(f.scans[1].scan.until, start);
  assert.equal(f.row.checkpoint, start);
  assert.equal(f.row.job, null);
  assert.equal(f.docs[0].status, 'review');
  assert.equal(f.deliveries.length, 0);
});

const reissue = { ...invoice, messageId: 'replacement', hash: 'b'.repeat(64) };

async function preview(f: ReturnType<typeof fixture>, items: InvoiceCandidate[], dismissedPortalIds: string[] = []) {
  f.row.job = seal(workspace, { inboxIds: [a], preview: true, company: 'Test AS', since: checkpoint, until: start });
  f.row.next_run = new Date().toISOString();
  f.provider.scan = async () => ({ items, dismissedPortalIds });
  await f.run();
  assert.equal(f.row.job, null);
  assert.equal(scanProgress(f.row), null);
}

test('possible duplicates stay reviewable and only count on deliberate export, once', async t => {
  const f = fixture(t);
  await preview(f, [invoice, reissue, { ...invoice, messageId: 'identical' }]);
  const ctx = await f.context();
  assert.equal(await used(ctx), 1);
  const [, possible, exact] = f.docs;
  assert.equal(possible.status, 'review');
  assert.equal(possible.reason, 'possible_duplicate');
  assert.equal(exact.status, 'duplicate');
  await countSelected(ctx, [exact]);
  assert.equal(await used(ctx), 1);
  await countSelected(ctx, [possible]);
  assert.equal(await used(ctx), 2);
  await preview(f, [invoice, reissue]);
  assert.equal(await used(ctx), 2);
  assert.equal(await sendDocument(ctx, f.row, structuredClone(possible), true), true);
  assert.equal(await used(ctx), 2);
  assert.equal(f.deliveries.length, 1);
});

test('sending a possible duplicate requires a slot and never charges prior months', async t => {
  const f = fixture(t);
  f.permissions.plan = 'personal';
  await preview(f, [invoice, reissue]);
  const ctx = await f.context();
  const [, copy] = f.docs;
  for (let i = 0; i < 49; i++) f.docs.push({ ...f.docs[0], id: 'other-' + i });
  assert.equal(await used(ctx), 50);
  await assert.rejects(sendDocument(ctx, f.row, structuredClone(copy), true), /limit/);
  assert.equal(f.deliveries.length, 0);
  assert.equal(copy.status, 'review');
  assert.equal(copy.counted, false);
  t.mock.timers.tick(31 * 86400000);
  assert.equal(await sendDocument(ctx, f.row, structuredClone(copy), true), true);
  assert.equal(await used(ctx), 0);
  assert.equal(copy.counted, false);
});

test('corrected identifiers restore a unique review within the limit and release newly detected copies', async t => {
  const f = fixture(t);
  f.permissions.plan = 'personal';
  const clipped = { ...reissue, reason: 'incomplete', confident: false };
  const corrected = { ...clipped, number: 'INV-123-002' };
  await preview(f, [invoice, clipped]);
  const ctx = await f.context();
  const copy = f.docs[1];
  for (let i = 0; i < 49; i++) f.docs.push({ ...f.docs[0], id: 'other-' + i, fingerprint: 'other-' + i, business_key: null });
  await preview(f, [corrected]);
  assert.equal(f.row.error_code, 'limit_reached');
  assert.equal(copy.counted, false);
  f.docs.pop();
  await preview(f, [corrected]);
  assert.equal(await used(ctx), 50);
  assert.equal(copy.reason, 'incomplete');
  assert.equal(open<Payload>(workspace, copy.payload).item.number, corrected.number);
  await preview(f, [clipped]);
  assert.equal(copy.reason, 'possible_duplicate');
  assert.equal(await used(ctx), 49);
  assert.equal(f.deliveries.length, 0);
});

test('manual rescans can improve missing fields and company holds without auto-sending or reopening skipped items', async t => {
  const f = fixture(t);
  const partial = { ...invoice, reason: 'incomplete', confident: false, amount: null };
  await preview(f, [partial]);
  for (const reason of ['company_missing', 'company_mismatch']) {
    await preview(f, [{ ...invoice, reason, confident: false }]);
    assert.equal(f.docs[0].reason, reason);
    assert.equal(f.docs[0].status, 'review');
  }
  await preview(f, [partial]);
  assert.equal(f.docs[0].reason, 'company_mismatch');
  await preview(f, [invoice]);
  assert.equal(f.docs[0].reason, 'preview');
  assert.equal(f.docs[0].auto_revision, null);
  assert.equal(await used(await f.context()), 1);
  assert.equal(f.deliveries.length, 0);
  f.docs[0].status = 'skipped';
  await preview(f, [invoice]);
  assert.equal(f.docs[0].status, 'skipped');
});

test('only positively re-evaluated portal hints are retired, preserving every row', async t => {
  const f = fixture(t);
  const hint = { ...invoice, attachmentId: '', reason: 'portal', confident: false, number: null };
  await preview(f, [hint, { ...hint, messageId: 'other', hash: 'b'.repeat(64) },
    { ...hint, messageId: 'recovered', hash: 'c'.repeat(64) }]);
  await preview(f, [{ ...invoice, messageId: 'recovered', hash: 'd'.repeat(64) }], ['other']);
  assert.deepEqual(f.docs.map(d => d.status), ['review', 'skipped', 'skipped', 'ready']);
  assert.equal(await used(await f.context()), 1);
});

test('rescan with a changed exclusion cannot refund or double charge previously reviewed files', async t => {
  const f = fixture(t);
  const ctx = await f.context();
  await preview(f, [invoice]);
  const saved = f.row.config;
  const cfg = open<{ settings: Settings }>(workspace, saved);
  cfg.settings.excludedSenders = [invoice.sender];
  f.row.config = seal(workspace, cfg);
  await preview(f, [invoice]);
  assert.equal(f.docs[0].reason, 'excluded');
  assert.equal(await used(ctx), 1);
  f.row.config = saved;
  await preview(f, [invoice]);
  assert.equal(f.docs[0].reason, 'preview');
  assert.equal(await used(ctx), 1);
  assert.equal(f.docs.length, 1);
  assert.equal(f.deliveries.length, 0);
});

test('a preview can withdraw an inconsistent old OCR total without another usage charge', async t => {
  const f = fixture(t);
  const old = { ...invoice, reason: 'ocr_review', confident: false };
  await preview(f, [old]);
  const payload = open<Payload>(workspace, f.docs[0].payload);
  delete payload.ocrVersion;
  f.docs[0].payload = seal(workspace, payload);
  await preview(f, [{ ...old, amount: null, currency: null }]);
  const refreshed = open<Payload>(workspace, f.docs[0].payload);
  assert.equal(refreshed.item.amount, null);
  assert.equal(refreshed.ocrVersion, 2);
  assert.equal(f.docs.length, 1);
  assert.equal(await used(await f.context()), 1);
  assert.equal(f.deliveries.length, 0);
});

const linkedReceipt: InvoiceCandidate = {
  ...invoice, kind: 'receipt', number: 'REC-567', linkedInvoiceNumber: 'inv-123',
  attachmentId: '2', hash: 'd'.repeat(64), amount: '14,00',
};

for (const first of ['invoice', 'receipt']) {
  test('linked documents on different pages send only the invoice, first page ' + first, async t => {
    const f = fixture(t, { receipts: true });
    f.provider.scan = async ({ scan }) => scan.cursor
      ? { items: [first === 'invoice' ? linkedReceipt : invoice] }
      : { items: [first === 'invoice' ? invoice : linkedReceipt], cursor: 'next' };
    await f.run();
    const proof = f.docs.find(d => open<Payload>(workspace, d.payload).item.kind === 'receipt')!;
    assert.equal(proof.status, 'skipped');
    assert.equal(proof.reason, 'paired_receipt');
    assert.equal(proof.auto_revision, null);
    assert.equal(proof.deliver_after, null);
    assert.equal(f.docs.find(d => d !== proof)?.status, 'sent');
    assert.equal(f.deliveries.length, 1);
    t.mock.timers.tick(900_000);
    await f.run();
    assert.equal(f.deliveries.length, 1);
  });
}

test('an invoice arriving after a submitted receipt waits for review', async t => {
  const f = fixture(t, { receipts: true });
  f.provider.scan = async () => ({ items: [linkedReceipt] });
  await f.run();
  f.provider.scan = async () => ({ items: [invoice] });
  t.mock.timers.tick(900_000);
  await f.run();
  assert.deepEqual(f.docs.map(d => d.status), ['sent', 'review']);
  assert.equal(f.deliveries.length, 1);
});

test('partial payments require review and refund or unrelated receipt documents remain independent', async t => {
  const f = fixture(t, { receipts: true, refunds: true });
  f.provider.scan = async () => ({ items: [
    invoice,
    { ...linkedReceipt, amount: '7.00' },
    { ...linkedReceipt, number: 'R2', attachmentId: '3', kind: 'refund', hash: 'e'.repeat(64) },
    { ...linkedReceipt, number: 'R3', attachmentId: '4', linkedInvoiceNumber: undefined, hash: 'f'.repeat(64) },
  ] });
  await f.run();
  assert.deepEqual(f.docs.map(d => d.status), ['sent', 'review', 'sent', 'sent']);
  assert.equal(f.deliveries.length, 3);
});

test('approved aliases reach scheduled scans and supplier destinations govern both manual and automatic sends', async t => {
  const f = fixture(t, {
    companyAliases: ['Example Ltd'], destinations: [email, drive],
    supplierRules: [{ sender: invoice.sender, kinds: ['invoice'], destinations: [drive] }],
  });
  f.provider.deliver = async () => 503;
  await f.run();
  assert.deepEqual((f.scans[0].scan as Record<string, unknown>).companyAliases, ['Example Ltd']);
  assert.equal(f.docs[0].status, 'failed');
  f.provider.deliver = async () => 204;
  assert.equal(await sendDocument(await f.context(), f.row, f.docs[0], true), true);
  assert.deepEqual(f.deliveries.map(d => [d.destination.type, d.manual]), [
    ['google_drive', false], ['google_drive', true],
  ]);
});

test('review mode pairs authenticated receipts but keeps other senders and unverifiable files separate', async t => {
  const f = fixture(t, { mode: 'review', receipts: true, trustedSenders: [] });
  f.provider.scan = async () => ({ items: [invoice, linkedReceipt,
    { ...linkedReceipt, attachmentId: '3', sender: 'other@example.test', hash: 'e'.repeat(64) },
    { ...linkedReceipt, attachmentId: '4', number: 'R4', confident: false, reason: 'unverified_sender', hash: 'f'.repeat(64) },
  ] });
  await f.run();
  assert.deepEqual(f.docs.map(d => d.status), ['review', 'skipped', 'review', 'review']);
  assert.equal(f.deliveries.length, 0);
});
