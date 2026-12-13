import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test, { type TestContext } from 'node:test';
import { defaults, type Settings } from './policy.ts';
import { access, open, pause, seal, type Collector, type Db, type Document, type Payload } from './store.ts';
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
    scan: (req: Scan) => Promise<{ items: InvoiceCandidate[]; cursor?: string }>;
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
    [a, 'sent', true], [b, 'duplicate', false], [b, 'review', true],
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
    return { items: [invoice], cursor: 'page-2' };
  };
  await f.run();
  assert.equal(f.row.checkpoint, checkpoint);
  assert.ok(f.row.job);
  assert.equal(f.scans.length, 1);
  await f.run();
  assert.equal(f.scans[1].scan.cursor, 'page-2');
  assert.equal(f.scans[1].scan.until, start);
  assert.equal(f.row.checkpoint, start);
  assert.equal(f.row.job, null);
  assert.equal(f.docs[0].status, 'review');
  assert.equal(f.deliveries.length, 0);
});
