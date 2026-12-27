// ---------------------------------------------------------------------------
// The 3-month Personal pass surfaces: who is offered it, which arm, the
// 72-hour cap rule, the holder's Billing state, the renewal rule, the notice
// freshness, the two emails, the paywall step 3 line and the board line. Last,
// mainland China, who gets the pass with Alipay and WeChat Pay.
//
// Run: node --test --experimental-strip-types --import ./scripts/register-ts-alias.mjs \
//        src/lib/billing/pass-offer.test.ts
// ---------------------------------------------------------------------------
import assert from 'node:assert/strict';
import test from 'node:test';

import { FakeSupabase, asClient } from '@/lib/billing/fake-supabase';
import type { ExperimentRecord } from '@/lib/experiments';
import type { ExperimentStore } from '@/lib/experiments';
import {
  CAP_DWELL_MS,
  capBannerDue,
  chinaWalletsForPage,
  chinaWalletsForPassNotice,
  evaluatePassOffer,
  loadPassBillingState,
  passBillingState,
  passCheckoutHref,
  passExperimentSubject,
  passOfferEligible,
  paywallEmailPassLine,
  recordPassOfferShownOnce,
  resolvePassArm,
} from './pass-offer.ts';
import { isPassRenewal, passNoticeFreshness, passNoticeSink } from './pass-notices.ts';
import type { ActivePass, PassRow } from './pass.ts';
import { composeBillingEmail } from '@/lib/email/billing-lifecycle';
import { composeFreeReset } from '@/lib/email/free-reset-email-template';
import { composePaywallFollowup, passSentence } from '@/lib/email/paywall-followup-templates';
import { passSummaryLine, summarisePasses } from '@/lib/analytics/pass-summary';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const NOW = new Date('2026-12-10T12:00:00Z');
const WS = '11111111-2222-4333-8444-555555555555';
const OWNER = '00000000-0000-4000-8000-0000000000aa';

function withMode<T>(mode: string | undefined, fn: () => Promise<T>): Promise<T> {
  const before = process.env.PERSONAL_PASS_ENABLED;
  if (mode === undefined) delete process.env.PERSONAL_PASS_ENABLED;
  else process.env.PERSONAL_PASS_ENABLED = mode;
  return fn().finally(() => {
    if (before === undefined) delete process.env.PERSONAL_PASS_ENABLED;
    else process.env.PERSONAL_PASS_ENABLED = before;
  });
}

function experiment(status: ExperimentRecord['status'] = 'running'): ExperimentRecord {
  return {
    key: 'personal_pass_3m',
    name: 'pass',
    description: null,
    status,
    variants: [
      { id: 'holdout', label: 'holdout', weight: 50 },
      { id: 'pass', label: 'pass', weight: 50 },
    ],
    winner_variant_id: null,
    retention_goal: 'mailbox_activity',
    retention_window_days: 7,
    created_at: '2026-10-24T00:00:00Z',
    updated_at: '2026-10-24T00:00:00Z',
    started_at: null,
    concluded_at: null,
  };
}

/** A store that pins the stored variant, and counts assignments. */
function store(stored: 'holdout' | 'pass', record: ExperimentRecord | null = experiment()) {
  const calls: string[] = [];
  const s: ExperimentStore = {
    async getExperiment() {
      return record;
    },
    async assign(_key, subjectId) {
      calls.push(subjectId);
      return stored;
    },
  };
  return { store: s, calls };
}

function pass(id: string, startsAt: Date, endsAt: Date, status: PassRow['status'] = 'active'): PassRow {
  return {
    id,
    user_id: OWNER,
    product: 'personal_pass_3m',
    plan: 'personal',
    stripe_checkout_session_id: `cs_${id}`,
    stripe_payment_intent_id: `pi_${id}`,
    amount_minor: 2900,
    currency: 'usd',
    starts_at: startsAt.toISOString(),
    ends_at: endsAt.toISOString(),
    status,
    reminder_queued_at: null,
    expired_at: null,
    refunded_at: null,
  };
}

// ---------------------------------------------------------------------------
// 72-hour rule
// ---------------------------------------------------------------------------

test('cap banner: due only when at a cap now AND the first hit is 72 h old', () => {
  const at = (msAgo: number) => new Date(NOW.getTime() - msAgo).toISOString();
  const none = { firstHitAt: null, atCapNow: false };
  assert.equal(capBannerDue({ now: NOW, actions: { firstHitAt: at(CAP_DWELL_MS), atCapNow: true }, inboxes: none }).cap, 'actions');
  assert.equal(capBannerDue({ now: NOW, actions: { firstHitAt: at(CAP_DWELL_MS - 1000), atCapNow: true }, inboxes: none }).due, false);
  // Hit long ago but no longer at the cap (the period reset, or an inbox removed).
  assert.equal(capBannerDue({ now: NOW, actions: { firstHitAt: at(10 * DAY), atCapNow: false }, inboxes: none }).due, false);
  assert.equal(capBannerDue({ now: NOW, actions: none, inboxes: { firstHitAt: at(4 * DAY), atCapNow: true } }).cap, 'inboxes');
  // At the cap, but never recorded hitting it: not due.
  assert.equal(capBannerDue({ now: NOW, actions: { firstHitAt: null, atCapNow: true }, inboxes: none }).due, false);
  // A future hit (clock skew) or garbage is never due.
  assert.equal(capBannerDue({ now: NOW, actions: { firstHitAt: at(-DAY), atCapNow: true }, inboxes: none }).due, false);
  assert.equal(capBannerDue({ now: NOW, actions: { firstHitAt: 'nope', atCapNow: true }, inboxes: none }).due, false);
});

// ---------------------------------------------------------------------------
// Eligibility and arms
// ---------------------------------------------------------------------------

test('the experiment subject is the workspace uuid without dashes', () => {
  assert.equal(passExperimentSubject(WS), '11111111222243338444555555555555');
  assert.equal(passExperimentSubject('not-a-uuid'), null);
  assert.equal(passExperimentSubject(null), null);
});

test('only an owned Free workspace with no subscription, comp or pass is eligible', () => {
  const base = { isOwner: true, workspacePlan: 'free', billing: null, compedGrant: false, active: null };
  assert.equal(passOfferEligible(base), true);
  assert.equal(passOfferEligible({ ...base, isOwner: false }), false);
  assert.equal(passOfferEligible({ ...base, workspacePlan: 'personal' }), false);
  assert.equal(passOfferEligible({ ...base, compedGrant: true }), false);
  for (const status of ['active', 'trialing', 'past_due', 'unpaid']) {
    assert.equal(passOfferEligible({ ...base, billing: { plan: 'personal', subscription_status: status } }), false);
  }
  // A cancelled subscription is a Free account again.
  assert.equal(passOfferEligible({ ...base, billing: { plan: 'free', subscription_status: 'canceled' } }), true);
  const active: ActivePass = { current: pass('p1', NOW, new Date(NOW.getTime() + DAY)), queued: null, coveredUntil: new Date(NOW.getTime() + DAY) };
  assert.equal(passOfferEligible({ ...base, active }), false);
});

test('off and on never touch the experiment; holdout assigns and follows the stored arm', async () => {
  const off = store('pass');
  assert.equal(await resolvePassArm(WS, 'off', off.store), null);
  const on = store('holdout');
  assert.equal(await resolvePassArm(WS, 'on', on.store), 'pass');
  assert.equal(off.calls.length + on.calls.length, 0);

  const treated = store('pass');
  assert.equal(await resolvePassArm(WS, 'holdout', treated.store), 'pass');
  assert.deepEqual(treated.calls, ['11111111222243338444555555555555']);
  const held = store('holdout');
  assert.equal(await resolvePassArm(WS, 'holdout', held.store), 'holdout');
  // A draft or missing experiment serves the control and records nothing.
  const draft = store('pass', experiment('draft'));
  assert.equal(await resolvePassArm(WS, 'holdout', draft.store), 'holdout');
  assert.equal(draft.calls.length, 0);
  const missing = store('pass', null);
  assert.equal(await resolvePassArm(WS, 'holdout', missing.store), 'holdout');
});

function seedWorkspace(db: FakeSupabase, patch: Record<string, unknown> = {}) {
  db.seed('workspaces', [{ id: WS, owner_id: OWNER, plan: 'free', deleted_at: null, ...patch }]);
}

test('checkout_return: shown to the pass arm only, and pass_offer_shown once a day', async () => {
  await withMode('holdout', async () => {
    const db = new FakeSupabase();
    seedWorkspace(db);
    const holdout = await evaluatePassOffer({
      userId: OWNER, workspaceId: WS, surface: 'checkout_return', now: NOW, db: asClient(db), store: store('holdout').store,
    });
    assert.equal(holdout.show, false);
    assert.equal(db.table('product_funnel_events').length, 0);

    const treated = await evaluatePassOffer({
      userId: OWNER, workspaceId: WS, surface: 'checkout_return', now: NOW, db: asClient(db), store: store('pass').store,
    });
    assert.equal(treated.show, true);
    assert.equal(treated.arm, 'pass');
    assert.equal(treated.endsAt, '2027-03-10T12:00:00.000Z');
    const shown = db.table('product_funnel_events');
    assert.equal(shown.length, 1);
    assert.equal(shown[0].stage, 'pass_offer_shown');
    assert.equal(shown[0].category, 'checkout_return');
  });
});

test('nobody else sees it: someone else, a subscriber, the switch off', async () => {
  const db = new FakeSupabase();
  seedWorkspace(db);
  const ask = (userId = OWNER) =>
    evaluatePassOffer({ userId, workspaceId: WS, surface: 'checkout_return', now: NOW, db: asClient(db), store: store('pass').store });
  await withMode('off', async () => assert.equal((await ask()).show, false));
  await withMode(undefined, async () => assert.equal((await ask()).show, false));
  await withMode('on', async () => {
    assert.equal((await ask('00000000-0000-4000-8000-0000000000bb')).show, false);
    assert.equal((await ask()).show, true);
    db.seed('user_billing', [{ user_id: OWNER, plan: 'personal', subscription_status: 'active' }]);
    assert.equal((await ask()).show, false);
  });
});

test('pass_offer_shown is deduplicated per workspace, surface and UTC day', async () => {
  const db = new FakeSupabase();
  db.seed('product_funnel_events', [
    { workspace_id: WS, stage: 'pass_offer_shown', category: 'cap_banner', occurred_at: '2026-12-10T01:00:00Z' },
  ]);
  assert.equal(await recordPassOfferShownOnce(asClient(db), WS, 'cap_banner', NOW), false);
  assert.equal(await recordPassOfferShownOnce(asClient(db), WS, 'checkout_return', NOW), true);
  assert.equal(
    await recordPassOfferShownOnce(asClient(db), WS, 'cap_banner', new Date('2026-12-11T00:30:00Z')),
    true,
  );
});

test('the paywall step 3 line: pass arm only, an absolute pass link', async () => {
  await withMode('holdout', async () => {
    const db = new FakeSupabase();
    seedWorkspace(db);
    const line = await paywallEmailPassLine(WS, NOW, { db: asClient(db), store: store('pass').store, base: 'https://mcpemails.com' });
    assert.ok(line);
    assert.equal(line.endsOn, '10 March 2027');
    assert.equal(
      line.url,
      'https://mcpemails.com/api/stripe/checkout/start?product=personal_pass_3m&arm=pass&from=paywall_email_3',
    );
    assert.equal(await paywallEmailPassLine(WS, NOW, { db: asClient(db), store: store('holdout').store }), null);
  });
  await withMode('off', async () => {
    const db = new FakeSupabase();
    seedWorkspace(db);
    assert.equal(await paywallEmailPassLine(WS, NOW, { db: asClient(db), store: store('pass').store }), null);
  });
});

test('step 3 carries the pass sentence after the subscription options, and only when given', () => {
  const plain = composePaywallFollowup({ step: 3, paywallKind: 'action_cap', unsubscribeToken: 'tok' });
  const withPass = composePaywallFollowup({
    step: 3,
    paywallKind: 'action_cap',
    unsubscribeToken: 'tok',
    pass: { endsOn: '10 March 2027', url: 'https://mcpemails.com/x' },
  });
  assert.ok(plain && withPass);
  assert.equal(plain.text.includes('3 months, paid once'), false);
  const sentence = passSentence({ endsOn: '10 March 2027', url: '' });
  assert.match(sentence, /Personal, 3 months, paid once, \$29\. Nothing renews\./);
  assert.ok(withPass.text.includes(sentence));
  // Below the plans, and the call to action is still the plan comparison.
  assert.ok(withPass.text.indexOf(sentence) > withPass.text.indexOf('a month:'));
  assert.equal(withPass.subject, plain.subject);
  for (const word of [/trial/i, /deal/i, /save/i, /—/]) assert.equal(word.test(sentence), false);
  // Steps 1 and 2 ignore it.
  const step1 = composePaywallFollowup({ step: 1, paywallKind: 'action_cap', unsubscribeToken: 'tok', pass: { endsOn: 'x', url: 'y' } });
  assert.equal(step1?.text.includes('paid once'), false);
});

test('passCheckoutHref carries the product, arm and surface', () => {
  assert.equal(
    passCheckoutHref({ surface: 'cap_banner', arm: 'pass', locale: 'de' }),
    '/api/stripe/checkout/start?product=personal_pass_3m&lang=de&arm=pass&from=cap_banner',
  );
});

// ---------------------------------------------------------------------------
// Holder state on Billing
// ---------------------------------------------------------------------------

test('Billing state: the anchored first charge is the pass end, the queued pass and the last week', () => {
  const ends = new Date(NOW.getTime() + 20 * DAY);
  const active: ActivePass = { current: pass('p1', new Date(NOW.getTime() - 70 * DAY), ends), queued: null, coveredUntil: ends };
  const state = passBillingState(active, { now: NOW, checkoutOpen: true });
  assert.equal(state.firstCharge.month, ends.toISOString());
  assert.equal(state.firstCharge.year, ends.toISOString());
  assert.equal(state.inLastWeek, false);
  assert.equal(state.canAddPass, true);
  assert.equal(state.nextPassEndsAt, new Date(Date.UTC(2027, 2, 30, 12)).toISOString());

  assert.equal(state.monthlyOpensAt, null, 'monthly fits in the last month');
  // Billing sends a CNY pass back to the wallet checkout, wherever its holder is.
  assert.equal(state.paidInCny, false);
  const cny: ActivePass = { ...active, current: { ...active.current, currency: 'cny' } };
  assert.equal(passBillingState(cny, { now: NOW }).paidInCny, true);

  // A pass ending beyond the first monthly period: monthly is not offered
  // until it fits (no trial_end fallback); yearly is, from the pass end.
  const far = new Date(NOW.getTime() + 80 * DAY);
  const long: ActivePass = { current: pass('p2', NOW, far), queued: null, coveredUntil: far };
  const longState = passBillingState(long, { now: NOW });
  assert.equal(longState.firstCharge.month, null);
  assert.equal(longState.firstCharge.year, far.toISOString());
  assert.ok(longState.monthlyOpensAt);
  const opens = Date.parse(longState.monthlyOpensAt);
  assert.ok(opens > NOW.getTime() && opens < far.getTime());
  assert.equal(new Date(opens).getUTCHours(), 0, 'a whole UTC day');
  assert.equal(passBillingState(long, { now: new Date(opens) }).monthlyOpensAt, null);

  // Within the hour: charged today.
  const soon = new Date(NOW.getTime() + 30 * 60 * 1000);
  const ending: ActivePass = { current: pass('p3', NOW, soon), queued: null, coveredUntil: soon };
  const endingState = passBillingState(ending, { now: NOW });
  assert.equal(endingState.firstCharge.month, null);
  assert.equal(endingState.inLastWeek, true);

  // One queued pass already: no third, and the cover runs to the queued end.
  const queuedEnd = new Date(ends.getTime() + 90 * DAY);
  const stacked: ActivePass = { current: active.current, queued: pass('p4', ends, queuedEnd, 'scheduled'), coveredUntil: queuedEnd };
  const stackedState = passBillingState(stacked, { now: NOW, checkoutOpen: true });
  assert.equal(stackedState.canAddPass, false);
  assert.equal(stackedState.queuedEndsAt, queuedEnd.toISOString());
  // With checkout switched off, never offered.
  assert.equal(passBillingState(active, { now: NOW, checkoutOpen: false }).canAddPass, false);
});

// ---------------------------------------------------------------------------
// Renewal and notice freshness
// ---------------------------------------------------------------------------

test('a renewal is a purchase during a held pass or within 14 days of its end', () => {
  const p = { id: 'a', starts_at: '2026-09-01T00:00:00Z', ends_at: '2026-12-01T00:00:00Z', status: 'expired' as const };
  assert.equal(isPassRenewal([p], new Date('2026-11-20T00:00:00Z')), true);
  assert.equal(isPassRenewal([p], new Date('2026-12-15T00:00:00Z')), true);
  assert.equal(isPassRenewal([p], new Date('2026-12-15T00:00:01Z')), false);
  assert.equal(isPassRenewal([{ ...p, status: 'refunded' }], new Date('2026-11-20T00:00:00Z')), false);
  assert.equal(isPassRenewal([p], new Date('2026-11-20T00:00:00Z'), 'a'), false);
  assert.equal(isPassRenewal([], NOW), false);
});

test('notice freshness: refunded, subscribed, followed by another pass, and timing', () => {
  const ends = new Date(NOW.getTime() + 5 * DAY);
  const row = { id: 'p1', user_id: OWNER, starts_at: new Date(NOW.getTime() - 85 * DAY).toISOString(), ends_at: ends.toISOString(), status: 'active' as const };
  const fresh = (template: string, patch: Partial<Parameters<typeof passNoticeFreshness>[0]> = {}) =>
    passNoticeFreshness({ template, pass: row, userPasses: [row], billing: null, now: NOW, ...patch });
  assert.deepEqual(fresh('pass_ending_7d'), { send: true });
  assert.equal(fresh('pass_ended').send, false);
  assert.deepEqual(fresh('pass_ended', { now: new Date(ends.getTime() + HOUR) }), { send: true });
  assert.deepEqual(fresh('pass_ending_7d', { pass: { ...row, status: 'refunded' } }), { send: false, reason: 'pass_refunded' });
  assert.deepEqual(fresh('pass_ending_7d', { billing: { plan: 'personal', subscription_status: 'active' } }), { send: false, reason: 'subscription_started' });
  const next = { ...row, id: 'p2', starts_at: ends.toISOString(), ends_at: new Date(ends.getTime() + 90 * DAY).toISOString(), status: 'scheduled' as const };
  assert.deepEqual(fresh('pass_ending_7d', { userPasses: [row, next] }), { send: false, reason: 'pass_renewed' });
  assert.deepEqual(fresh('pass_ending_7d', { pass: null }), { send: false, reason: 'no_longer_due' });
});

test('the sink queues exactly two notices per pass, once, and nothing when lifecycle mail is off', async () => {
  const before = process.env.BILLING_LIFECYCLE_EMAILS;
  try {
    const db = new FakeSupabase();
    db.seed('user_billing', [{ user_id: OWNER, stripe_customer_id: 'cus_1' }]);
    db.seed('users', [{ id: OWNER, email: 'Owner@Example.test' }]);
    const notices = [
      { template: 'pass_ending_7d' as const, userId: OWNER, passId: 'p1', endsAt: '2027-03-10T12:00:00.000Z', sendAfter: '2027-03-03T12:00:00.000Z' },
      { template: 'pass_ended' as const, userId: OWNER, passId: 'p1', endsAt: '2027-03-10T12:00:00.000Z', sendAfter: '2027-03-10T12:00:00.000Z' },
    ];
    process.env.BILLING_LIFECYCLE_EMAILS = 'off';
    await passNoticeSink(asClient(db))(notices);
    assert.equal(db.table('billing_email_sends').length, 0);

    process.env.BILLING_LIFECYCLE_EMAILS = 'queue_only';
    await passNoticeSink(asClient(db))(notices);
    await passNoticeSink(asClient(db))(notices.slice(1));
    const rows = db.table('billing_email_sends');
    assert.deepEqual(rows.map((r) => r.template), ['pass_ending_7d', 'pass_ended']);
    assert.ok(rows.every((r) => r.stripe_customer_id === 'cus_1' && r.scope_key === 'p1' && r.recipient === 'owner@example.test'));
  } finally {
    if (before === undefined) delete process.env.BILLING_LIFECYCLE_EMAILS;
    else process.env.BILLING_LIFECYCLE_EMAILS = before;
  }
});

// ---------------------------------------------------------------------------
// The two emails
// ---------------------------------------------------------------------------

test('pass_ending_7d: the date, what Free means, what stays, and three options', () => {
  const email = composeBillingEmail('pass_ending_7d', { planId: 'personal', periodEnd: '2027-03-10T12:00:00.000Z' });
  assert.ok(email);
  assert.equal(email.category, 'transactional');
  assert.equal(email.unsubscribeUrl, undefined);
  assert.equal(email.subject, 'Your MCPEmails Personal pass ends on 10 March 2027');
  assert.match(email.body, /150 email actions a month and one inbox for new connections/);
  assert.match(email.body, /Your inboxes, drafts and settings stay\./);
  assert.match(email.body, /Subscribe monthly, \$9 a month, first charge on 10 March 2027/);
  assert.match(email.body, /Yearly, \$86\.40 a year, first charge on 10 March 2027/);
  assert.match(email.body, /Another 3 months, \$29, paid once/);
  assert.match(email.body, /checkout\/start\?plan=personal&interval=month/);
  assert.match(email.body, /checkout\/start\?product=personal_pass_3m/);
  for (const word of [/trial/i, /last chance/i, /\bsave\b/i, /—/, /30 days/]) assert.equal(word.test(email.body), false);
});

test('pass_ended: ended, on Free, the options without a first-charge date', () => {
  const email = composeBillingEmail('pass_ended', { planId: 'personal', periodEnd: '2027-03-10T12:00:00.000Z' });
  assert.ok(email);
  assert.equal(email.subject, 'Your MCPEmails Personal pass has ended');
  assert.match(email.body, /ended on 10 March 2027, and the workspace is on Free/);
  assert.equal(/first charge/.test(email.body), false);
  assert.equal(composeBillingEmail('pass_ended', {}), null);
});

// ---------------------------------------------------------------------------
// The board line
// ---------------------------------------------------------------------------

test('the board counts active and this month, never refunded or internal passes', () => {
  const rows = [
    { user_id: 'u1', starts_at: '2026-11-20T00:00:00Z', ends_at: '2027-02-20T00:00:00Z', status: 'active', created_at: '2026-11-20T00:00:00Z' },
    { user_id: 'u2', starts_at: '2026-12-02T00:00:00Z', ends_at: '2027-03-02T00:00:00Z', status: 'active', created_at: '2026-12-02T00:00:00Z' },
    { user_id: 'u3', starts_at: '2026-12-03T00:00:00Z', ends_at: '2027-03-03T00:00:00Z', status: 'refunded', created_at: '2026-12-03T00:00:00Z' },
    { user_id: 'u4', starts_at: '2026-08-01T00:00:00Z', ends_at: '2026-11-01T00:00:00Z', status: 'expired', created_at: '2026-08-01T00:00:00Z' },
    { user_id: 'me', starts_at: '2026-12-04T00:00:00Z', ends_at: '2027-03-04T00:00:00Z', status: 'active', created_at: '2026-12-04T00:00:00Z' },
  ];
  const summary = summarisePasses(rows, 1, NOW, new Set(['me']));
  assert.deepEqual(summary, { active: 2, soldThisMonth: 1, renewed: 1 });
  assert.equal(passSummaryLine(summary), 'Passes: 2 active, 1 sold this month, 1 renewed');
});

// ---------------------------------------------------------------------------
// A pass holder who also subscribes, or whose subscription is paused
// ---------------------------------------------------------------------------

function seedHolder(db: FakeSupabase, billing: Record<string, unknown> | null) {
  seedWorkspace(db);
  // In the last week, so the reminder would be due on the pass alone.
  db.seed('user_passes', [{ ...pass('held', new Date(NOW.getTime() - 85 * DAY), new Date(NOW.getTime() + 3 * DAY)) }]);
  if (billing) db.seed('user_billing', [{ user_id: OWNER, ...billing }]);
}

test('a subscriber who also holds a pass gets no pass panel and no last-week banner', async () => {
  await withMode('on', async () => {
    const db = new FakeSupabase();
    seedHolder(db, { plan: 'personal', subscription_status: 'trialing', stripe_subscription_id: 'sub_1' });
    assert.equal(await loadPassBillingState(asClient(db), OWNER, true, NOW), null);
    const reminder = await evaluatePassOffer({
      userId: OWNER, workspaceId: WS, surface: 'pass_reminder', now: NOW, db: asClient(db),
    });
    assert.equal(reminder.show, false);
  });
});

test('a holder without a subscription keeps the pass panel and the banner', async () => {
  await withMode('on', async () => {
    const db = new FakeSupabase();
    seedHolder(db, { plan: 'free', subscription_status: 'canceled', stripe_subscription_id: 'sub_old' });
    const state = await loadPassBillingState(asClient(db), OWNER, true, NOW);
    assert.ok(state);
    assert.equal(state.inLastWeek, true);
    assert.equal(state.canAddPass, true);
    const reminder = await evaluatePassOffer({
      userId: OWNER, workspaceId: WS, surface: 'pass_reminder', now: NOW, db: asClient(db),
    });
    assert.equal(reminder.show, true);
    // Somebody else's pass is never theirs to see.
    assert.equal(await loadPassBillingState(asClient(db), OWNER, false, NOW), null);
  });
});

test('a paused subscriber is never offered a pass, and a holder among them cannot add one', async () => {
  const paused = { plan: 'free', subscription_status: 'paused', stripe_subscription_id: 'sub_paused' };
  const base = { isOwner: true, workspacePlan: 'free', billing: null, compedGrant: false, active: null };
  assert.equal(passOfferEligible({ ...base, billing: paused }), false);
  // 'paused' without a stored subscription is not a live subscription.
  assert.equal(passOfferEligible({ ...base, billing: { ...paused, stripe_subscription_id: null } }), true);

  await withMode('on', async () => {
    const db = new FakeSupabase();
    seedWorkspace(db);
    db.seed('user_billing', [{ user_id: OWNER, ...paused }]);
    const offer = await evaluatePassOffer({
      userId: OWNER, workspaceId: WS, surface: 'checkout_return', now: NOW, db: asClient(db), store: store('pass').store,
    });
    assert.equal(offer.show, false);

    const holder = new FakeSupabase();
    seedHolder(holder, paused);
    const state = await loadPassBillingState(asClient(holder), OWNER, true, NOW);
    assert.ok(state, 'the pass is still shown');
    assert.equal(state.canAddPass, false);
    const reminder = await evaluatePassOffer({
      userId: OWNER, workspaceId: WS, surface: 'pass_reminder', now: NOW, db: asClient(holder),
    });
    assert.equal(reminder.show, false);
  });
});

// ---------------------------------------------------------------------------
// Mainland China (STRIPE_CHINA_WALLETS, src/lib/stripe/china-wallets.ts)
// ---------------------------------------------------------------------------

/** Run with the pass in `mode` and the wallet switch as given. */
async function withWallets<T>(
  wallets: string | undefined,
  fn: () => Promise<T>,
  { mode = 'holdout', forceUsd }: { mode?: string; forceUsd?: string } = {},
): Promise<T> {
  const names = ['STRIPE_CHINA_WALLETS', 'STRIPE_FORCE_USD'] as const;
  const before = names.map((name) => process.env[name]);
  const set = (name: string, value: string | undefined) => {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  };
  set('STRIPE_CHINA_WALLETS', wallets);
  set('STRIPE_FORCE_USD', forceUsd);
  try {
    return await withMode(mode, fn);
  } finally {
    names.forEach((name, i) => set(name, before[i]));
  }
}

const CHINA_LINK = '/api/stripe/checkout/start?product=personal_pass_3m&arm=china';

test('mainland China sees the pass at once on every surface, and never enters the experiment', async () => {
  await withWallets('cny', async () => {
    const db = new FakeSupabase();
    seedWorkspace(db);
    // The arm that would hide the pass, and no cap reached: neither matters.
    const held = store('holdout');
    for (const surface of ['cap_banner', 'inbox_cap', 'checkout_return'] as const) {
      for (const visitor of [{ country: 'CN' }, { country: 'US', timeZone: 'Asia/Shanghai' }]) {
        assert.deepEqual(
          await evaluatePassOffer({
            userId: OWNER, workspaceId: WS, surface, ...visitor, now: NOW, db: asClient(db), store: held.store,
          }),
          { show: true, arm: 'china', endsAt: '2027-03-10T12:00:00.000Z', wallets: 'cny' },
          `${surface} ${JSON.stringify(visitor)}`,
        );
      }
    }
    assert.deepEqual(held.calls, []);
    // Filed under its own category, never under a surface the test counts.
    const filed = new Set(db.table('product_funnel_events').map((row) => `${row.stage}/${row.category}`));
    assert.deepEqual([...filed], ['pass_offer_shown/china_wallets']);
  });
});

test('the offer carries the mode, and STRIPE_FORCE_USD turns cny into usd and wechat off', async () => {
  const ask = async () => {
    const db = new FakeSupabase();
    seedWorkspace(db);
    return evaluatePassOffer({ userId: OWNER, workspaceId: WS, surface: 'inbox_cap', country: 'CN', now: NOW, db: asClient(db) });
  };
  assert.equal((await withWallets('usd', ask)).wallets, 'usd');
  assert.equal((await withWallets('wechat', ask)).wallets, 'wechat');
  assert.equal((await withWallets('cny', ask, { forceUsd: 'true' })).wallets, 'usd');
  assert.deepEqual(await withWallets('wechat', ask, { forceUsd: 'true' }), { show: false, arm: null, endsAt: null });
});

test('nobody outside mainland China sees anything new, whatever the switch says', async () => {
  const visitors = [{}, { country: 'HK' }, { country: 'TW', timeZone: 'Asia/Taipei' }, { country: 'SG', timeZone: 'Asia/Singapore' }, { timeZone: 'Asia/Macau' }];
  await withWallets('cny', async () => {
    for (const visitor of visitors) {
      const db = new FakeSupabase();
      seedWorkspace(db);
      const treated = store('pass');
      const ask = (surface: 'checkout_return' | 'inbox_cap') =>
        evaluatePassOffer({ userId: OWNER, workspaceId: WS, surface, ...visitor, now: NOW, db: asClient(db), store: treated.store });
      assert.deepEqual(await ask('inbox_cap'), { show: false, arm: null, endsAt: null });
      assert.deepEqual(treated.calls, [], 'the new surface assigns nobody');
      assert.deepEqual(await ask('checkout_return'), { show: true, arm: 'pass', endsAt: '2027-03-10T12:00:00.000Z' });
      assert.equal(treated.calls.length, 1);
      assert.equal(db.table('product_funnel_events')[0].category, 'checkout_return');
    }
  });
});

test('a workspace that saw the wallet offer keeps it on a visit from elsewhere', async () => {
  await withWallets('cny', async () => {
    const db = new FakeSupabase();
    seedWorkspace(db);
    const treated = store('pass');
    const ask = (visitor: { country?: string; timeZone?: string }) =>
      evaluatePassOffer({ userId: OWNER, workspaceId: WS, surface: 'checkout_return', ...visitor, now: NOW, db: asClient(db), store: treated.store });
    await ask({ timeZone: 'Asia/Shanghai' });
    assert.equal((await ask({ country: 'DE', timeZone: 'Europe/Berlin' })).arm, 'china');
    assert.deepEqual(treated.calls, []);
  });
});

test('the wallet offer needs an eligible workspace and a pass on sale', async () => {
  const db = new FakeSupabase();
  seedWorkspace(db);
  const ask = (userId = OWNER) =>
    evaluatePassOffer({ userId, workspaceId: WS, surface: 'inbox_cap', country: 'CN', now: NOW, db: asClient(db) });
  assert.equal((await withWallets('cny', ask, { mode: 'off' })).show, false);
  await withWallets('cny', async () => {
    assert.equal((await ask('00000000-0000-4000-8000-0000000000bb')).show, false);
    assert.equal((await ask()).show, true);
    db.seed('user_billing', [{ user_id: OWNER, plan: 'personal', subscription_status: 'active' }]);
    assert.equal((await ask()).show, false);
  });
});

test('from wechat to cny: a workspace that saw the offer sees the new one, with nothing to migrate', async () => {
  const db = new FakeSupabase();
  seedWorkspace(db);
  const ask = (visitor: { country?: string }) => () =>
    evaluatePassOffer({ userId: OWNER, workspaceId: WS, surface: 'cap_banner', ...visitor, now: NOW, db: asClient(db) });
  assert.equal((await withWallets('wechat', ask({ country: 'CN' }))).wallets, 'wechat');
  // From abroad, on the record the first visit left.
  assert.equal((await withWallets('cny', ask({ country: 'DE' }))).wallets, 'cny');
});

test('switch off: a mainland visitor gets the answers of today, and nothing more is read', async () => {
  const here = { country: 'CN', timeZone: 'Asia/Shanghai' };
  for (const off of [undefined, 'off', 'true', 'eur']) {
    await withWallets(off, async () => {
      for (const arm of ['pass', 'holdout'] as const) {
        const answers = [];
        for (const visitor of [{}, here]) {
          const db = new FakeSupabase();
          seedWorkspace(db);
          const experimentStore = store(arm);
          const answer = await evaluatePassOffer({
            userId: OWNER, workspaceId: WS, surface: 'checkout_return', ...visitor, now: NOW, db: asClient(db), store: experimentStore.store,
          });
          answers.push(JSON.stringify([answer, experimentStore.calls, [...db.tables.keys()], db.table('product_funnel_events')]));
        }
        assert.equal(answers[1], answers[0]);
      }
      const db = new FakeSupabase();
      seedWorkspace(db);
      assert.equal(
        (await evaluatePassOffer({ userId: OWNER, workspaceId: WS, surface: 'inbox_cap', ...here, now: NOW, db: asClient(db) })).show,
        false,
      );
      assert.equal(await chinaWalletsForPage('CN'), null);
    });
  }
});

test('what a page is told: the mode, and whether the country already says mainland China', async () => {
  await withWallets('cny', async () => {
    assert.deepEqual(await chinaWalletsForPage('CN'), { mode: 'cny', mainland: true });
    assert.deepEqual(await chinaWalletsForPage('HK'), { mode: 'cny', mainland: false });
    assert.deepEqual(await chinaWalletsForPage(null), { mode: 'cny', mainland: false });
  });
  assert.deepEqual(await withWallets('wechat', () => chinaWalletsForPage('CN')), { mode: 'wechat', mainland: true });
  assert.equal(await withWallets('wechat', () => chinaWalletsForPage('CN'), { forceUsd: 'true' }), null);
  // No pass on sale: nothing to pay for.
  assert.equal(await withWallets('cny', () => chinaWalletsForPage('CN'), { mode: 'off' }), null);
});

test('the marketing emails sell a mainland workspace the wallet checkout, without an arm', async () => {
  const line = async (db: FakeSupabase, held: ReturnType<typeof store>) =>
    paywallEmailPassLine(WS, NOW, { db: asClient(db), store: held.store, base: 'https://mcpemails.com', surface: 'free_reset_email' });
  await withWallets('cny', async () => {
    // By the country it signed up from, or by the offer it saw behind a VPN.
    const byCountry = new FakeSupabase();
    seedWorkspace(byCountry, { acquisition_country: 'CN' });
    const byOffer = new FakeSupabase();
    seedWorkspace(byOffer, { acquisition_country: 'US' });
    byOffer.seed('product_funnel_events', [{ workspace_id: WS, stage: 'pass_offer_shown', category: 'china_wallets' }]);
    for (const db of [byCountry, byOffer]) {
      const held = store('holdout');
      assert.deepEqual(await line(db, held), {
        endsOn: '10 March 2027',
        endsAt: '2027-03-10T12:00:00.000Z',
        url: `https://mcpemails.com${CHINA_LINK}&from=free_reset_email&tz=Asia%2FShanghai`,
        wallets: 'cny',
      });
      assert.deepEqual(held.calls, []);
    }
    // Anyone else keeps the arm and the link of today.
    const other = new FakeSupabase();
    seedWorkspace(other, { acquisition_country: 'US' });
    const treated = store('pass');
    const ordinary = await line(other, treated);
    assert.equal(ordinary?.url, 'https://mcpemails.com/api/stripe/checkout/start?product=personal_pass_3m&arm=pass&from=free_reset_email');
    assert.equal('wallets' in (ordinary ?? {}), false);
    assert.equal(treated.calls.length, 1);
  });
  // Off: a mainland workspace is one of the experiment again.
  await withWallets('off', async () => {
    const db = new FakeSupabase();
    seedWorkspace(db, { acquisition_country: 'CN' });
    assert.equal(await line(db, store('holdout')), null);
  });
});

test('the email sentence quotes the price of the checkout it links to, and what it takes', () => {
  const at = { endsOn: '10 March 2027', url: '' };
  for (const mode of ['wechat', 'cny'] as const) {
    assert.match(passSentence({ ...at, wallets: mode }), /paid once, CN¥199\./);
    assert.match(passSentence({ ...at, endsAt: '2027-03-10T12:00:00.000Z', wallets: mode }, 'zh'), /(?<!CN)¥199/);
  }
  assert.equal(passSentence({ ...at, wallets: 'usd' }), `${passSentence(at)} You can pay for the 3 months with Alipay. No international card needed.`);
  assert.match(passSentence({ ...at, wallets: 'wechat' }), / You can pay for the 3 months with WeChat Pay\. No international card needed\.$/);
  assert.match(passSentence({ ...at, wallets: 'cny' }), / You can pay for the 3 months with Alipay or WeChat Pay\. No international card needed\.$/);
  // The wallet checkout keeps its price, whatever currency the plans are quoted in.
  for (const currency of ['eur', 'jpy'] as const) {
    assert.notEqual(passSentence(at, 'en', currency), passSentence(at));
    for (const wallets of ['usd', 'wechat', 'cny'] as const) {
      assert.equal(passSentence({ ...at, wallets }, 'en', currency), passSentence({ ...at, wallets }));
    }
  }
});

test('wechat: the marketing emails name WeChat Pay and never Alipay', () => {
  const pass = { endsOn: '10 March 2027', url: 'https://mcpemails.com/x', wallets: 'wechat' as const };
  const resetOn = new Date('2027-01-01T00:00:00Z');
  for (const mail of [
    composePaywallFollowup({ step: 3, paywallKind: 'action_cap', unsubscribeToken: 'tok', pass }),
    composeFreeReset({ arm: 'consented', refusedDays: 2, resetOn, unsubscribeToken: 'tok', pass }),
  ]) {
    assert.ok(mail);
    for (const part of [mail.text, mail.html]) {
      assert.match(part, /CN¥199/);
      assert.match(part, /with WeChat Pay\. No international card needed\./);
      assert.doesNotMatch(part, /alipay/i);
    }
  }
});

test('a pass notice leads back to the wallets for whoever bought there or lives there', async () => {
  const row = { user_id: OWNER, scope_key: 'held' };
  const seeded = (currency: string, country: string | null) => {
    const db = new FakeSupabase();
    seedWorkspace(db, { acquisition_country: country });
    db.seed('user_passes', [{ ...pass('held', NOW, NOW), currency }]);
    return db;
  };
  await withWallets('cny', async () => {
    assert.equal(await chinaWalletsForPassNotice(asClient(seeded('cny', 'US')), row), 'cny');
    assert.equal(await chinaWalletsForPassNotice(asClient(seeded('usd', 'CN')), row), 'cny');
    const shown = seeded('usd', null);
    shown.seed('product_funnel_events', [{ workspace_id: WS, category: 'china_wallets' }]);
    assert.equal(await chinaWalletsForPassNotice(asClient(shown), row), 'cny');
    assert.equal(await chinaWalletsForPassNotice(asClient(seeded('usd', 'US')), row), null);
    assert.equal(await chinaWalletsForPassNotice(asClient(seeded('cny', 'CN')), { ...row, user_id: null }), null);
    // A failure sends the ordinary notice.
    assert.equal(await chinaWalletsForPassNotice(null as never, row), null);
  });
  for (const mode of ['usd', 'wechat'] as const) {
    await withWallets(mode, async () => {
      assert.equal(await chinaWalletsForPassNotice(asClient(seeded('cny', 'CN')), row), mode);
    });
  }
  await withWallets('off', async () => {
    const db = seeded('cny', 'CN');
    assert.equal(await chinaWalletsForPassNotice(asClient(db), row), null);
  });
});

test('the ending emails offer another pass in the same wallet checkout', () => {
  const payload = { planId: 'personal', periodEnd: '2027-03-10T12:00:00.000Z' } as const;
  for (const template of ['pass_ending_7d', 'pass_ended'] as const) {
    const plain = composeBillingEmail(template, payload);
    const cny = composeBillingEmail(template, { ...payload, chinaWallets: 'cny' });
    const usd = composeBillingEmail(template, { ...payload, chinaWallets: 'usd' });
    const wechat = composeBillingEmail(template, { ...payload, chinaWallets: 'wechat' });
    const zh = composeBillingEmail(template, { ...payload, chinaWallets: 'cny', locale: 'zh' });
    assert.ok(plain && cny && usd && wechat && zh);
    assert.match(cny.body, /Another 3 months, CN¥199, paid once/);
    assert.ok(cny.body.includes(`${CHINA_LINK}&from=pass_reminder&tz=Asia%2FShanghai`));
    assert.match(usd.body, /Another 3 months, \$29, paid once/);
    // Also for a workspace whose plans are quoted in euro.
    const euro = { ...payload, priceCurrency: 'eur' } as const;
    assert.match(composeBillingEmail(template, euro)!.body, /Another 3 months, €29, paid once/);
    assert.match(composeBillingEmail(template, { ...euro, chinaWallets: 'usd' })!.body, /Another 3 months, \$29, paid once/);
    assert.match(composeBillingEmail(template, { ...euro, chinaWallets: 'wechat' })!.body, /Another 3 months, CN¥199, paid once/);
    assert.ok(usd.body.includes(CHINA_LINK));
    assert.match(zh.body, /(?<!CN)¥199/);
    assert.ok(zh.body.includes('product=personal_pass_3m&lang=zh&arm=china'));
    // Each names what its checkout takes, after the link, in the text and the HTML.
    for (const [mail, wallets] of [[usd, 'Alipay'], [wechat, 'WeChat Pay'], [cny, 'Alipay or WeChat Pay']] as const) {
      const sentence = `You can pay for the 3 months with ${wallets}. No international card needed.`;
      assert.ok(mail.body.indexOf(sentence) > mail.body.indexOf(CHINA_LINK), sentence);
      assert.ok(mail.htmlBody.includes(`>${sentence}</p>`), sentence);
    }
    // wechat is that email with Alipay gone, and nothing else.
    assert.equal(wechat.body, cny.body.replace('Alipay or ', ''));
    assert.equal(wechat.htmlBody, cny.htmlBody.replace('Alipay or ', ''));
    assert.doesNotMatch(wechat.body + wechat.htmlBody, /alipay/i);
    // Another pass comes first and is the button, since a subscription needs a
    // card. The subscriptions follow, in USD. Everyone else's email is as it was.
    for (const mail of [cny, usd, wechat, zh]) {
      assert.ok(mail.body.indexOf('product=personal_pass_3m') < mail.body.indexOf('plan=personal'));
      assert.ok(mail.htmlBody.lastIndexOf('product=personal_pass_3m') > mail.htmlBody.lastIndexOf('plan=personal'));
    }
    assert.ok(plain.body.indexOf('plan=personal') < plain.body.indexOf('product=personal_pass_3m'));
    assert.deepEqual(composeBillingEmail(template, { ...payload, chinaWallets: null }), plain);
    assert.equal(plain.body.includes('china'), false);
  }
});
