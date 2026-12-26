// Invoice copy email: one per invoice id, whatever the webhook does.
//
// Run: node --test --experimental-strip-types --import ./scripts/register-ts-alias.mjs \
//        src/lib/email/invoice-copy.test.ts src/lib/billing/invoice-recipients.test.ts
import assert from 'node:assert/strict';
import test from 'node:test';
import type Stripe from 'stripe';

import {
  composeInvoiceCopy,
  invoiceEmailFrom,
  invoiceAmount,
  sendInvoiceCopy,
  supabaseInvoiceCopyStore,
  type InvoiceCopyStore,
  type SendFn,
} from './invoice-copy.ts';

function invoice(over: Partial<Record<string, unknown>> = {}): Stripe.Invoice {
  return {
    id: 'in_test_1',
    object: 'invoice',
    status: 'paid',
    customer: 'cus_test_1',
    number: 'ABC-0001',
    amount_paid: 1900,
    total: 1900,
    currency: 'eur',
    created: 1795000000,
    status_transitions: { paid_at: 1795000000 },
    hosted_invoice_url: 'https://invoice.stripe.com/i/test',
    invoice_pdf: 'https://pay.stripe.com/invoice/test/pdf',
    parent: { subscription_details: { metadata: { user_id: 'u-1' } } },
    ...over,
  } as unknown as Stripe.Invoice;
}

/** In-memory store whose claim() enforces the primary key like Postgres. */
function memoryStore(recipients: Record<string, string[]>) {
  const claimed = new Map<string, { status: string }>();
  const store: InvoiceCopyStore = {
    userIdFor: async (_c, meta) => meta,
    recipientsFor: async (u) => recipients[u] ?? [],
    localeFor: async () => 'de',
    claim: async (row) => {
      if (claimed.has(row.invoiceId)) return 'duplicate';
      claimed.set(row.invoiceId, { status: 'claimed' });
      return 'claimed';
    },
    finish: async (id, patch) => {
      claimed.set(id, { status: patch.status });
    },
  };
  return { store, claimed };
}

function recordingSender(result: { id: string | null; error: string | null } = { id: 're_1', error: null }) {
  const calls: Array<{ to: string[]; subject: string; key: string; text: string }> = [];
  const send: SendFn = async (payload, key) => {
    calls.push({ to: payload.to, subject: payload.subject, key, text: payload.text });
    return result;
  };
  return { send, calls };
}

test('a paid invoice with recipients sends one email with number, amount, date and both links', async () => {
  const { store, claimed } = memoryStore({ 'u-1': ['books@example.com'] });
  const { send, calls } = recordingSender();
  assert.equal(await sendInvoiceCopy(invoice(), { store, send }), 'sent');
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].to, ['books@example.com']);
  assert.equal(calls[0].subject, 'MCPEmails Rechnung ABC-0001');
  assert.equal(calls[0].key, 'invoice-copy-in_test_1');
  assert.match(calls[0].text, /19,00\s€/);
  assert.match(calls[0].text, /2026/);
  assert.match(calls[0].text, /https:\/\/invoice\.stripe\.com\/i\/test/);
  assert.match(calls[0].text, /https:\/\/pay\.stripe\.com\/invoice\/test\/pdf/);
  assert.equal(claimed.get('in_test_1')?.status, 'sent');
});

test('a retried or second invoice.paid for the same invoice never sends again', async () => {
  const { store } = memoryStore({ 'u-1': ['books@example.com'] });
  const { send, calls } = recordingSender();
  assert.equal(await sendInvoiceCopy(invoice(), { store, send }), 'sent');
  assert.equal(await sendInvoiceCopy(invoice(), { store, send }), 'duplicate');
  // Concurrent deliveries: only one claim wins.
  const both = await Promise.all([
    sendInvoiceCopy(invoice({ id: 'in_test_2' }), { store, send }),
    sendInvoiceCopy(invoice({ id: 'in_test_2' }), { store, send }),
  ]);
  assert.deepEqual(both.sort(), ['duplicate', 'sent']);
  assert.equal(calls.length, 2);
});

test('a failed send is recorded and not retried by a redelivery', async () => {
  const { store, claimed } = memoryStore({ 'u-1': ['books@example.com'] });
  const { send, calls } = recordingSender({ id: null, error: 'boom' });
  assert.equal(await sendInvoiceCopy(invoice(), { store, send }), 'failed');
  assert.equal(claimed.get('in_test_1')?.status, 'failed');
  assert.equal(await sendInvoiceCopy(invoice(), { store, send }), 'duplicate');
  assert.equal(calls.length, 1);
});

test('nothing is sent or claimed without recipients, an owner, or a paid invoice', async () => {
  const { store, claimed } = memoryStore({ 'u-1': [] });
  const { send, calls } = recordingSender();
  assert.equal(await sendInvoiceCopy(invoice(), { store, send }), 'no_recipients');
  assert.equal(await sendInvoiceCopy(invoice({ parent: null }), { store, send }), 'no_user');
  assert.equal(await sendInvoiceCopy(invoice({ status: 'open' }), { store, send }), 'not_paid');
  assert.equal(await sendInvoiceCopy(invoice({ hosted_invoice_url: null }), { store, send }), 'unusable_invoice');
  assert.equal(calls.length, 0);
  assert.equal(claimed.size, 0);
});

test('a store that throws never throws out of the send', async () => {
  const { store } = memoryStore({ 'u-1': ['books@example.com'] });
  store.recipientsFor = async () => {
    throw new Error('db down');
  };
  const { send } = recordingSender();
  assert.equal(await sendInvoiceCopy(invoice(), { store, send }), 'failed');
});

test('the Supabase store maps a unique violation on the claim to duplicate', async () => {
  const inserted = new Set<string>();
  const db = {
    from(table: string) {
      assert.equal(table, 'invoice_copy_sends');
      return {
        insert: async (row: { invoice_id: string }) => {
          if (inserted.has(row.invoice_id)) return { error: { code: '23505', message: 'duplicate key' } };
          inserted.add(row.invoice_id);
          return { error: null };
        },
      };
    },
  };
  const store = supabaseInvoiceCopyStore(db as never);
  const row = { invoiceId: 'in_x', userId: 'u-1', customerId: 'cus_1', recipientCount: 1 };
  assert.equal(await store.claim(row), 'claimed');
  assert.equal(await store.claim(row), 'duplicate');
});

test('every locale composes, and the amount keeps its cents', () => {
  for (const locale of ['en', 'nb', 'de', 'pt', 'ja', 'es', 'fr', 'it', 'ko', 'zh'] as const) {
    const out = composeInvoiceCopy(locale, {
      invoiceId: 'in_1', number: 'N-1', amountCents: 1950, currency: 'usd',
      paidAt: new Date('2026-12-01T10:00:00Z'), hostedUrl: 'https://x.test/i', pdfUrl: null,
    });
    assert.ok(out.subject.includes('N-1'), locale);
    assert.match(out.html, /href="https:\/\/x\.test\/i"/, locale);
    assert.ok(!out.text.includes('—'), `${locale}: no em dash`);
  }
  assert.match(invoiceAmount('en', 1950, 'usd'), /^(US)?\$19\.50$/);
  assert.match(invoiceAmount('en', 1500, 'jpy'), /¥1,500$/);
  // Chinese: the amount stays in the charged currency, and the copy says 账单
  // (a 发票 is a Chinese tax invoice, which this is not).
  assert.match(invoiceAmount('zh', 1950, 'usd'), /^(US)?\$19\.50$/);
  const zh = composeInvoiceCopy('zh', {
    invoiceId: 'in_1', number: 'N-1', amountCents: 1950, currency: 'usd',
    paidAt: new Date('2026-12-01T10:00:00Z'), hostedUrl: 'https://x.test/i', pdfUrl: 'https://x.test/p',
  });
  assert.equal(zh.subject, 'MCPEmails 账单 N-1');
  assert.ok(zh.text.includes('2026年12月1日'));
  assert.doesNotMatch(`${zh.subject}\n${zh.text}`, /发票|您/);
});

test('the amount is the invoice total, so a credit-paid invoice does not read 0', async () => {
  const { store } = memoryStore({ 'u-1': ['books@example.com'] });
  const { send, calls } = recordingSender();
  await sendInvoiceCopy(invoice({ id: 'in_credit', amount_paid: 0, total: 100, currency: 'usd' }), { store, send });
  assert.match(calls[0].text, /1,00/);
});

test('the sender follows the lifecycle domain, with overrides and a root-domain fallback', () => {
  assert.equal(invoiceEmailFrom({ INVOICE_EMAIL_FROM: 'X <x@a.com>' }), 'X <x@a.com>');
  assert.equal(
    invoiceEmailFrom({ LIFECYCLE_EMAIL_FROM: 'Asgeir <asgeir@updates.mcpemails.com>' }),
    'MCPEmails <invoices@updates.mcpemails.com>',
  );
  assert.equal(invoiceEmailFrom({ LIFECYCLE_EMAIL_FROM: 'asgeir@updates.mcpemails.com' }), 'MCPEmails <invoices@updates.mcpemails.com>');
  assert.equal(invoiceEmailFrom({}), 'MCPEmails <hello@mcpemails.com>');
});
