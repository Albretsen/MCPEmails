// ---------------------------------------------------------------------------
// The funnel's plan vocabulary is bounded on purpose: `product_funnel_events`
// stores a CHECK-constrained category, not a free-text slug, and anything the
// coercion does not recognise is written down as "free".
//
// That default is correct for a legacy value like `enterprise` and catastrophic
// for a live tier. A Personal customer coerced to `free` pays every month and
// still appears as a non-converting free user in every growth readout, which is
// the exact failure the 2026-08-19 review spent a day chasing in the SQL views.
//
// Run: node --test --experimental-strip-types --import ./scripts/register-ts-alias.mjs \
//        src/lib/analytics/billing-funnel.test.ts
// ---------------------------------------------------------------------------
import assert from 'node:assert/strict';
import test from 'node:test';

// eslint-disable-next-line no-restricted-imports -- typed in-memory test transport, no service credentials
import { createClient } from '@supabase/supabase-js';
import type { Database } from '@/types/database.types';
import { securityReviewSummary, loadSecurityReviews } from './security-reviews.ts';
import { billingTarget, planCategory } from './billing-funnel.ts';

test('a Personal customer is recorded as Personal, not collapsed into free', () => {
  assert.equal(planCategory('personal'), 'personal');
  assert.equal(planCategory('solo'), 'solo');
  assert.equal(planCategory('pro'), 'pro');
  assert.equal(planCategory('free'), 'free');
});

test('an unrecognised plan still degrades to free rather than throwing', () => {
  // The other half of the same rule: the fallback has to stay, it just must not
  // swallow a tier that is being sold.
  assert.equal(planCategory('enterprise'), 'free');
  assert.equal(planCategory(''), 'free');
  assert.equal(planCategory(null), 'free');
  assert.equal(planCategory(undefined), 'free');
});

test('both Personal checkout targets are in the bounded event vocabulary', () => {
  assert.equal(billingTarget('personal', 'month'), 'personal_month');
  assert.equal(billingTarget('personal', 'year'), 'personal_year');
});

const question = (email: string, workspace_id: string | null = null, created_at = '2026-11-02') => ({
  email, workspace_id, created_at, source: workspace_id ? 'form_signed_in' : 'form_signed_out',
});

test('review inquiries count one contact from the earliest question and checkout, excluding internal accounts', () => {
  const report = securityReviewSummary([
    question('A@example.org', null, '2026-11-10'),
    question(' a@example.org '),
    question('b@example.org', 'company'),
    question('c@example.org'),
    question('a+tag@example.org'),
    question('own@mcpemails.com'),
    question('staff+test@example.org'),
    question('external@example.org', 'internal'),
  ], [
    { id: 'a', ownerEmail: 'a@example.org', paidAt: '2026-11-05' },
    { id: 'company', ownerEmail: 'another@example.org', paidAt: '2026-11-01' },
    { id: 'c1', ownerEmail: 'C@example.org', paidAt: '2026-11-08' },
    { id: 'c2', ownerEmail: 'c@example.org', paidAt: '2026-11-02' },
    { id: 'internal', ownerEmail: 'staff@example.org', paidAt: '2026-11-08' },
  ], new Set(['staff@example.org']));
  assert.deepEqual(report, { contacts: 4, tickets: 5, later: 1, prior: 2, unmatched: 1 });
});

test('signed-in tickets follow their own workspace, never another one owned by that email', () => {
  const report = securityReviewSummary([
    question('a@example.org', 'new'),
    question('b@example.org', 'team'),
  ], [
    { id: 'old', ownerEmail: 'a@example.org', paidAt: '2026-11-01' },
    { id: 'team', ownerEmail: 'someone@example.org', paidAt: '2026-11-04' },
  ], new Set());
  assert.deepEqual(report, { contacts: 2, tickets: 2, later: 1, prior: 0, unmatched: 1 });
});

test('Trust report requests only attribution fields and paginates without putting email in URLs', async () => {
  const requests: URL[] = [];
  const db = createClient<Database>('https://db.example.org', 'fixture', {
    global: { fetch: async input => {
      const url = new URL(String(input));
      requests.push(url);
      const table = url.pathname.split('/').at(-1);
      const rows = table === 'support_tickets'
        ? url.searchParams.get('offset') === '0'
          ? Array(500).fill(question('a@example.org'))
          : [question('b@example.org', 'company')]
        : table === 'billing_funnel_by_workspace'
          ? [{ workspace_id: 'company', paid_at: '2026-11-20' }]
          : table === 'workspaces'
            ? [{ id: 'company', users: { email: 'owner@example.org' } }]
            : [];
      return Response.json(rows);
    } },
  });
  const report = await loadSecurityReviews(db, new Date('2026-12-01'));
  assert.deepEqual(report, { contacts: 2, tickets: 501, later: 1, prior: 0, unmatched: 1 });
  const filters = requests[0].searchParams;
  assert.equal(filters.get('select'), 'email,source,workspace_id,created_at');
  assert.equal(filters.get('context->>from'), 'eq.trust');
  assert.equal(filters.get('context->>code'), 'eq.security-review');
  assert.deepEqual(filters.getAll('created_at'), ['gte.2026-09-02T00:00:00.000Z', 'lte.2026-12-01T00:00:00.000Z']);
  assert.ok(requests.every(url => !decodeURIComponent(url.href).includes('@')));
});
