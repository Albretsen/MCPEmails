// The cached Stripe reads behind the annual switch card.
//
// Run: node --test --experimental-strip-types --experimental-test-module-mocks \
//        --import ./scripts/register-ts-alias.mjs src/lib/billing/annual-switch-cache.test.ts
import assert from 'node:assert/strict';
import test, { mock } from 'node:test';

const store = new Map<string, string>();
(mock as unknown as { module(s: string, o: { namedExports: Record<string, unknown> }): void }).module('next/cache', {
  namedExports: {
    // As Next does it: JSON in, JSON out, and a throw stores nothing.
    unstable_cache: (read: () => Promise<unknown>, key: string[]) => async () => {
      const id = key.join('|');
      if (!store.has(id)) store.set(id, JSON.stringify(await read()));
      return JSON.parse(store.get(id)!);
    },
  },
});
const { cachedAnnualSwitchDeps } = await import('./annual-switch-server.ts');

const sub = {
  id: 'sub_1', status: 'active', currency: 'eur', cancel_at: null, cancel_at_period_end: false,
  pause_collection: { behavior: 'void' }, customer: 'cus_private',
  metadata: { mcpe_downgrade_effective_at: '1800000000', note: 'x' },
  items: { data: [{ id: 'si_1', price: { id: 'price_m', metadata: { plan: 'personal' }, unit_amount: 900 } }] },
};

function live() {
  const calls = { subscription: 0, invoices: 0 };
  let failing = false;
  return {
    calls,
    fail(on: boolean) { failing = on; },
    deps: {
      retrieveSubscription: async () => { calls.subscription++; if (failing) throw new Error('stripe down'); return sub; },
      listPaidInvoices: async () => { calls.invoices++; return [{ status: 'paid', amount_paid: 900, customer_email: 'private' }]; },
    },
  };
}

test('one Stripe read per billing version, and only the fields the rule uses', async () => {
  store.clear();
  const stripe = live();
  const deps = cachedAnnualSwitchDeps('v1', stripe.deps);
  const first = await deps.retrieveSubscription('sub_1');
  assert.deepEqual(await deps.retrieveSubscription('sub_1'), first);
  assert.deepEqual(first, {
    id: 'sub_1', status: 'active', currency: 'eur', cancel_at: null, cancel_at_period_end: false,
    pause_collection: { behavior: 'void' },
    metadata: { mcpe_downgrade_effective_at: '1800000000' },
    items: { data: [{ price: { id: 'price_m', metadata: { plan: 'personal' } } }] },
  });
  await deps.listPaidInvoices('sub_1');
  assert.deepEqual(await deps.listPaidInvoices('sub_1'), [{ status: 'paid', amount_paid: 900 }]);
  assert.deepEqual(stripe.calls, { subscription: 1, invoices: 1 });
});

test('a new billing version reads Stripe again', async () => {
  store.clear();
  const stripe = live();
  await cachedAnnualSwitchDeps('v1', stripe.deps).retrieveSubscription('sub_1');
  await cachedAnnualSwitchDeps('v2', stripe.deps).retrieveSubscription('sub_1');
  assert.equal(stripe.calls.subscription, 2);
});

test('a failed read is not remembered', async () => {
  store.clear();
  const stripe = live();
  const deps = cachedAnnualSwitchDeps('v1', stripe.deps);
  stripe.fail(true);
  await assert.rejects(deps.retrieveSubscription('sub_1'), /stripe down/);
  stripe.fail(false);
  assert.equal((await deps.retrieveSubscription('sub_1')).id, 'sub_1');
});
