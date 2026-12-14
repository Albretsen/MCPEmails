import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { deliverInvoice, readInvoice, scanInvoices } from './engine.ts';

const ctx = { workspaceId: 'workspace', inboxId: 'inbox', userId: 'user' };
const bytes = Buffer.from('%PDF-test');
const source = {
  messageId: 'one', attachmentId: '0', filename: 'sample.pdf', contentType: 'application/pdf',
  hash: createHash('sha256').update(bytes).digest('hex'),
};
const scan = { since: '2026-12-01T00:00:00Z', until: '2026-12-02T00:00:00Z', company: 'Demo AS' };

test('private edge bridge binds each call to one actor and strips document metadata from delivery requests', async t => {
  const original = process.env;
  process.env = { ...original, NEXT_PUBLIC_SUPABASE_URL: 'https://example.invalid', SUPABASE_SERVICE_ROLE_KEY: 'test-service' };
  t.after(() => { process.env = original; });
  const responses = [
    Response.json({ items: [], cursor: '50:0' }),
    new Response(bytes), new Response('changed'), new Response(null, { status: 204 }),
    new Response('unexpected success'), new Response('private detail', { status: 403 }),
    new Response('private detail', { status: 409 }), Response.json({ malformed: true }),
  ];
  const requests: Record<string, unknown>[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, 'https://example.invalid/functions/v1/mcp-server/invoice-collection');
    assert.equal(init.method, 'POST');
    assert.equal(new Headers(init.headers).get('Authorization'), 'Bearer test-service');
    assert.equal(init.redirect, 'error');
    assert.equal(init.cache, 'no-store');
    const request = JSON.parse(String(init.body));
    assert.equal(request.workspaceId, ctx.workspaceId);
    assert.equal(request.inboxId, ctx.inboxId);
    assert.equal(request.userId, ctx.userId);
    requests.push(request);
    return responses.shift();
  });
  assert.deepEqual(await scanInvoices(ctx, scan), { items: [], cursor: '50:0' });
  assert.deepEqual(await readInvoice(ctx, source), bytes);
  await assert.rejects(readInvoice(ctx, source), /invoice_source_changed/);
  const target = { type: 'onedrive', value: 'Invoices' } as const;
  await deliverInvoice(ctx, source, target, true, 'drive-id:demo@example.test');
  assert.deepEqual(requests.at(-1), {
    ...ctx, operation: 'deliver', manual: true, destination: target, expectedStorage: 'drive-id:demo@example.test',
    source: { messageId: 'one', attachmentId: '0', hash: source.hash },
  });
  await assert.rejects(deliverInvoice(ctx, source, target), /invoice_delivery_unconfirmed/);
  await assert.rejects(scanInvoices(ctx, scan), { message: 'invoice_access_denied' });
  await assert.rejects(readInvoice(ctx, source), { message: 'invoice_source_changed' });
  await assert.rejects(scanInvoices(ctx, scan), { message: 'invoice_service_failed' });
  await assert.rejects(readInvoice(ctx, { ...source, attachmentId: '' }), /invoice_unavailable/);
  assert.equal(requests.length, 8);
});

test('EU staging rejects invoice delivery before fetching the document', async t => {
  const previous = process.env;
  t.after(() => { process.env = previous; });
  process.env = { ...previous, APP_ENV: 'staging' };
  const request = t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected fetch'));
  const target = { type: 'onedrive', value: 'Invoices' } as const;
  await assert.rejects(deliverInvoice(ctx, source, target), /invoice_delivery_disabled_on_staging/);
  assert.equal(request.mock.callCount(), 0);
});
