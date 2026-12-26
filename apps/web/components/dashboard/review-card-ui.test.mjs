// ---------------------------------------------------------------------------
// Overview > the Trustpilot ask. Rules: src/lib/notices/review-card.mjs.
//
// Run with: npm run test:review-card-ui
// ---------------------------------------------------------------------------

import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { installDom, mount, flush } from '../../scripts/test-dom.mjs';

installDom();

const { default: AppLocaleProvider } = await import('../i18n/AppLocaleProvider.jsx');
const { ReviewCard } = await import('./ReviewCard.jsx');
const { REVIEW_URL, reviewAskDue, arrivedWithNotice, showReviewCard } = await import('../../src/lib/notices/review-card.mjs');
const en = (await import('../../messages/en/dashboard.json', { with: { type: 'json' } })).default;
const R = en.reviewCard;

async function render(t, props = {}) {
  const dismissed = [];
  const view = await mount(createElement(AppLocaleProvider, null, createElement(ReviewCard, {
    onDismiss: (keys) => dismissed.push(...keys),
    ...props,
  })));
  await flush();
  t.after(() => view.unmount());
  return { view, dismissed };
}

const card = (view) => view.container.querySelector('[data-review-card]');

test('shows the Trustpilot star, the link and the neutral copy', async (t) => {
  const { view } = await render(t);
  const link = card(view).querySelector('[data-review-card-open]');
  assert.equal(link.getAttribute('href'), REVIEW_URL);
  assert.equal(link.textContent, R.cta);
  assert.equal(Boolean(card(view).querySelector('[data-trustpilot-star]')), true);
});

test('both buttons report their answer, and an answered card is not drawn', async (t) => {
  for (const [selector, key] of [['[data-review-card-open]', 'review:trustpilot-opened'], ['button', 'review:trustpilot']]) {
    const { view, dismissed } = await render(t);
    card(view).querySelector(selector).click();
    await flush();
    assert.deepEqual(dismissed, [key]);
    const after = await render(t, { dismissed: [key] });
    assert.equal(Boolean(card(after.view)), false);
  }
});

test('never beside an account, billing or setup notice, or when not due', () => {
  assert.equal(showReviewCard({ due: true, blockers: [false, null, undefined] }), true);
  assert.equal(showReviewCard({ due: false }), false);
  assert.equal(showReviewCard({ due: true, blockers: [false, true] }), false);
  assert.equal(showReviewCard({ due: true, blockers: [{ kind: 'one' }] }), false);
});

test('due: owner, 14 days after the first payment, not answered', () => {
  const now = Date.parse('2026-12-08T00:00:00Z');
  const row = (days, workspace_id = 'w1', stage = 'checkout_completed') => ({ workspace_id, stage, occurred_at: new Date(now - days * 86_400_000).toISOString() });
  const due = (over) => reviewAskDue({ isOwner: true, paidRows: [row(14)], workspaceId: 'w1', now, ...over });
  assert.equal(due({}), true);
  assert.equal(due({ isOwner: false }), false);
  assert.equal(due({ paidRows: [] }), false);
  assert.equal(due({ paidRows: [row(13)] }), false);
  assert.equal(due({ paidRows: [row(20, 'w1', 'pass_checkout_completed')] }), true);
  assert.equal(due({ paidRows: [row(60, 'w2'), row(3)] }), false, 'first-week checklist owns this workspace');
  assert.equal(due({ dismissed: ['review:trustpilot'] }), false);
  assert.equal(due({ dismissed: ['review:trustpilot-opened'] }), false);
});

test('a return URL that opens something blocks it', () => {
  assert.equal(arrivedWithNotice(new URLSearchParams('')), false);
  for (const q of ['checkout=success', 'connected=gmail', 'error=x', 'joined=1']) {
    assert.equal(arrivedWithNotice(new URLSearchParams(q)), true, q);
  }
});

test('every translated locale has every key, without < or an em dash', async () => {
  for (const locale of ['en', 'nb', 'es', 'fr', 'de', 'pt', 'ja', 'it', 'ko', 'zh']) {
    const messages = (await import(`../../messages/${locale}/dashboard.json`, { with: { type: 'json' } })).default;
    assert.deepEqual(Object.keys(messages.reviewCard ?? {}).sort(), Object.keys(R).sort(), locale);
    for (const value of Object.values(messages.reviewCard)) assert.doesNotMatch(value, /[<—]/, locale);
  }
});
