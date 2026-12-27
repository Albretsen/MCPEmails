// ---------------------------------------------------------------------------
// The newsletter and approval page, on the real components: every state renders,
// every code the server can answer has words, only owners and admins get
// buttons, and approve posts exactly what was on screen, once.
//
// Run with: npm run test:newsletter-page-ui
// Only reserved example domains appear below.
// ---------------------------------------------------------------------------
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { installDom, mount, flush, waitFor } from '../../scripts/test-dom.mjs';

installDom();
globalThis.self ??= globalThis.window;
globalThis.IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} };

const { NextIntlClientProvider } = await import('next-intl');
const { NewsletterScreen } = await import('./NewsletterScreen.jsx');
const { RemovalScreen } = await import('./RemovalScreen.jsx');
const { copy } = await import('./copy.mjs');
const { routing } = await import('../../src/i18n/routing.ts');

const ID = '11111111-1111-4111-8111-111111111111';
const REQUEST = '22222222-2222-4222-8222-222222222222';
const NOW = Date.parse('2026-12-26T14:30:00Z');
const realNow = Date.now;
Date.now = () => NOW;
test.after(() => { Date.now = realNow; });

function view(over = {}) {
  return {
    id: ID, requestId: REQUEST, status: 'waiting_for_approval', platform: { key: 'mailchimp', name: 'Mailchimp' }, accountName: 'Bakery',
    subject: 'A new rye loaf', previewText: 'On the shelf from today.',
    list: { name: 'Regular customers', partName: null, people: 1842, asked: 1842, countedAt: '2026-12-26T13:20:00Z' },
    from: { name: 'Bakery', email: 'hello@bakery.example', replyTo: 'hello@bakery.example' },
    timeZone: 'Europe/Oslo', sendAt: '2027-01-08T09:00:00+01:00', decideBy: '2027-01-08T07:50:00Z', cancelUntil: null, sentAt: null,
    content: { html: '<p>Hi</p>', text: 'Hi', hash: 'hash-1' }, body: 'Hi', changed: [],
    links: [{ label: 'Book', url: 'https://bakery.example/book', host: 'bakery.example', button: true }, { label: 'Odd', url: 'javascript:alert(1)', host: '', button: false }],
    facts: [], picturesToAdd: [], checks: { unsubscribeLink: true, postalAddress: true, verifiedSender: true }, problems: [], tickNeeded: true,
    test: null, asked: { app: 'Claude', person: null, at: '2026-12-26T13:00:00Z' }, decided: null, totals: null, editUrl: null,
    can: { test: true, schedule: true, cancel: true, addPictures: false }, ...over,
  };
}

const REMOVAL = {
  requestId: REQUEST, status: 'waiting_for_approval', platform: { key: 'mailchimp', name: 'Mailchimp' }, accountName: 'Bakery',
  listName: 'Regular customers', people: [{ name: 'Ola', email: 'ola@bakery.example', quote: 'Please stop.' }], count: 1,
  decideBy: '2027-01-02T12:00:00Z', asked: { app: 'Claude', person: null, at: '2026-12-26T12:00:00Z' }, decided: null,
};

async function screen(t, over = {}, props = {}, Component = NewsletterScreen) {
  const data = Component === RemovalScreen ? { ...REMOVAL, ...over } : view(over);
  const page = await mount(createElement(NextIntlClientProvider, { locale: 'en', messages: {} },
    createElement(Component, { view: data, preview: '<!DOCTYPE html><p>Hi</p>', csrfToken: 'token-1', canManage: true, planAllows: true, serverNow: NOW, ...props })));
  t.after(() => page.unmount());
  return page.container;
}

function stubFetch(t, answer) {
  const calls = [];
  const previous = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), body: JSON.parse(init.body) });
    const body = await answer(calls.length);
    return { ok: body.ok, json: async () => body };
  };
  t.after(() => { globalThis.fetch = previous; });
  return calls;
}

const button = (root, label) => [...root.querySelectorAll('button')].find((b) => b.textContent.trim() === label);
const press = (node) => flush(() => node.click());
const en = copy.en;

function union(name) {
  const source = readFileSync(new URL('../../../../supabase/functions/mcp-server/newsletters/views.ts', import.meta.url), 'utf8');
  const body = source.slice(source.indexOf(`export type ${name} =`)).split(';')[0].replace(/\/\*\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  return [...body.matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
}

test('every refusal and problem code has words in every language', () => {
  const refusals = union('RefusalCode');
  const problems = union('ProblemCode');
  assert.ok(refusals.length > 40 && problems.length > 15);
  for (const locale of routing.locales) {
    const t = copy[locale];
    assert.ok(t, locale);
    for (const code of refusals) assert.ok(t.errors[code], `${locale} errors.${code}`);
    for (const code of problems) assert.ok(t.problems[code]?.title && t.problems[code]?.fix, `${locale} problems.${code}`);
  }
});

test('every state renders with its heading', async (t) => {
  for (const status of ['waiting_for_approval', 'draft', 'rejected', 'expired', 'cancelled', 'scheduled', 'sending', 'sent', 'unknown', 'gone']) {
    const root = await screen(t, { status, ...(status === 'waiting_for_approval' ? {} : { decideBy: null }) });
    const heading = root.querySelector('h1').textContent;
    assert.equal(heading, en.title[status].replace('{platform}', 'Mailchimp'), status);
    const decidable = ['waiting_for_approval', 'draft', 'rejected', 'expired'].includes(status);
    assert.equal(Boolean(button(root, en.decision.approve)), decidable, status);
  }
});

test('the frame runs nothing and shares no origin; only web addresses become links', async (t) => {
  const root = await screen(t);
  const frame = root.querySelector('iframe');
  assert.equal(frame.getAttribute('sandbox'), '');
  assert.equal(frame.getAttribute('referrerpolicy'), 'no-referrer');
  assert.ok(frame.getAttribute('title').includes('A new rye loaf'));
  assert.equal(root.querySelectorAll('a[href^="javascript"]').length, 0);
  assert.ok(root.textContent.includes('javascript:alert(1)'));
  assert.equal(root.querySelector('a[href="https://bakery.example/book"]').getAttribute('rel'), 'noopener noreferrer nofollow');
});

test('with no time chosen the picker starts at nine the next morning, in the zone of the newsletter', async (t) => {
  for (const [timeZone, date] of [['Europe/Oslo', '2026-12-27'], ['Asia/Tokyo', '2026-12-27'], ['Pacific/Kiritimati', '2026-12-28']]) {
    const root = await screen(t, { status: 'draft', requestId: null, decideBy: null, sendAt: null, timeZone });
    assert.ok(root.textContent.includes(en.decision.jumpApprove) && !root.textContent.includes(en.decision.jump), 'nothing to reject yet');
    await press(button(root, en.time.pick));
    assert.equal(root.querySelector('input[type="date"]').value, date, timeZone);
    assert.equal(root.querySelector('.nlp-time select').value, '09:00', timeZone);
  }
});

test('a problem says what it is about in words, never as a raw date or a bare number', async (t) => {
  const root = await screen(t, {
    picturesToAdd: ['The rye loaf', 'The oven'],
    problems: [
      { code: 'missing_pictures', blocks: true, detail: '2' }, { code: 'repeat', blocks: false, detail: '2026-12-13T08:00:00+00:00' },
      { code: 'unconfirmed', blocks: false, detail: 'We take bookings by phone.\nEntry is free.' },
    ],
  });
  assert.ok(root.querySelector('.nlp-warnings').textContent.includes('We take bookings by phone.\nEntry is free.'));
  assert.ok(root.querySelector('.review-banner').textContent.includes('The rye loaf, The oven'));
  assert.ok(root.querySelector('.nlp-warnings').textContent.includes('Sunday 13 December 2026, 09:00 Oslo time'));
  assert.equal(root.textContent.includes('2026-12-13T'), false);
});

test('a member or viewer reads everything and gets no button that changes anything', async (t) => {
  const root = await screen(t, {}, { canManage: false, csrfToken: null });
  for (const label of [en.decision.approve, en.decision.reject, en.test.button, en.time.change]) assert.equal(button(root, label), undefined, label);
  assert.ok(root.textContent.includes(en.decision.readOnly));
  assert.equal(root.querySelector('h1').textContent, en.title.waiting_others);
  const removal = await screen(t, {}, { canManage: false, csrfToken: null }, RemovalScreen);
  for (const page of [root, removal]) {
    assert.equal(/your approval|you approve/.test(page.querySelector('header').textContent), false, 'they cannot approve it');
    assert.ok(page.querySelector('header').textContent.includes('owner or admin'));
  }
});

test('a cancel that failed never says that nothing was scheduled', async (t) => {
  stubFetch(t, () => ({ ok: false, code: 'platform_busy', csrf_token: 'token-2' }));
  const root = await screen(t, { status: 'scheduled', decideBy: null, cancelUntil: '2027-01-08T07:55:00Z' });
  await press(button(root, en.after.cancel));
  await press(button(root, en.after.cancel));
  assert.ok(root.textContent.includes('It was not cancelled, so it may still go out.'));
  assert.equal(root.textContent.includes('Nothing was scheduled'), false);
});

test('a test with no clear answer says so, and the newsletter can still be approved', async (t) => {
  stubFetch(t, () => ({ ok: false, code: 'unknown_outcome', csrf_token: 'token-2' }));
  const root = await screen(t);
  await press(button(root, en.test.button));
  assert.ok(root.textContent.includes(en.testErrors.unknown_outcome));
  assert.ok(button(root, en.decision.approve));
});

test('after an answer that got lost nothing is posted again', async (t) => {
  const calls = stubFetch(t, () => { throw new Error('offline'); });
  const root = await screen(t, { tickNeeded: false });
  await press(button(root, en.decision.approve));
  await press(button(root, en.decision.approve));
  assert.equal(calls.length, 1);
  assert.ok(root.textContent.includes(en.errors.network));
});

test('approve needs the tick, posts what is on screen, and pressing twice posts once', async (t) => {
  let release;
  const calls = stubFetch(t, () => new Promise((done) => { release = () => done({ ok: true, view: view({ status: 'scheduled', decideBy: null }), csrf_token: 'token-2' }); }));
  const root = await screen(t);
  const box = root.querySelector('input[type="checkbox"]');
  assert.equal(box.checked, false);
  await press(button(root, en.decision.approve));
  assert.equal(calls.length, 0);
  assert.ok(root.textContent.includes(en.decision.tickError));
  await press(box);
  const approve = button(root, en.decision.approve);
  await flush(() => { approve.click(); approve.click(); });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `/api/newsletters/${ID}/approve`);
  assert.deepEqual(calls[0].body, {
    request_id: REQUEST, hash: 'hash-1', people: 1842, sendAt: '2027-01-08T09:00:00+01:00', listConfirmed: true, csrf_token: 'token-1',
  });
  assert.notEqual(root.querySelector('h1').textContent, en.title.scheduled);
  await flush(() => release());
  await waitFor(() => root.querySelector('h1').textContent === en.title.scheduled, { message: 'scheduled' });
  assert.ok(document.activeElement === root.querySelector('h1'));
});

test('a changed draft: says what changed, empties the tick, keeps the focus on the message', async (t) => {
  const calls = stubFetch(t, (n) => n === 1
    ? { ok: false, code: 'changed', view: view({ changed: ['subject'], content: { html: '<p>New</p>', text: 'New', hash: 'hash-2' } }), csrf_token: 'token-2' }
    : { ok: false, code: 'list_changed', people: { shown: 1842, now: 2410 }, csrf_token: 'token-3' });
  const root = await screen(t);
  const box = () => root.querySelector('input[type="checkbox"]');
  await press(box());
  await press(button(root, en.decision.approve));
  await waitFor(() => root.querySelector('[role="alert"]'), { message: 'alert' });
  assert.ok(root.textContent.includes('the subject'));
  assert.equal(box().checked, false);
  assert.ok(document.activeElement === root.querySelector('[role="alert"]'));
  await press(box());
  await press(button(root, en.decision.approve));
  await waitFor(() => root.textContent.includes('2,410 people'), { message: 'both numbers' });
  assert.equal(calls[1].body.hash, 'hash-2');
  assert.equal(calls[1].body.csrf_token, 'token-2');
});

test('no clear answer: says it is not known and takes the approve button away', async (t) => {
  stubFetch(t, () => ({ ok: false, code: 'unknown_outcome', csrf_token: 'token-2' }));
  const root = await screen(t, { tickNeeded: false });
  await press(button(root, en.decision.approve));
  await waitFor(() => root.textContent.includes('We do not know yet whether Mailchimp scheduled it'), { message: 'unknown' });
  assert.equal(Boolean(button(root, en.decision.approve)), false);
});

test('a request that closed while the tab was open cannot be approved', async (t) => {
  const root = await screen(t, { decideBy: '2026-12-26T14:00:00Z' });
  assert.equal(Boolean(button(root, en.decision.approve)), false);
  assert.ok(root.textContent.includes(en.closed));
});

test('unclear recipients: no count, no approve button', async (t) => {
  const root = await screen(t, {
    problems: [{ code: 'list_unclear', blocks: true, detail: null }], list: { name: '', partName: null, people: null, asked: 1842, countedAt: null },
  });
  assert.equal(Boolean(button(root, en.decision.approve)), false);
  assert.ok(root.textContent.includes('Not one list. Look in Mailchimp.'));
  assert.ok(root.textContent.includes(en.problems.list_unclear.title));
});

test('a blocking problem is explained on press and nothing is posted; drafts only has no button', async (t) => {
  const calls = stubFetch(t, () => ({ ok: true }));
  const root = await screen(t, { problems: [{ code: 'missing_address', blocks: true, detail: null }] });
  await press(button(root, en.decision.approve));
  assert.equal(calls.length, 0);
  assert.ok(root.textContent.includes(en.decision.fixFirst));
  const drafts = await screen(t, { problems: [{ code: 'drafts_only', blocks: true, detail: null }], can: { test: true, schedule: false, cancel: true } });
  assert.equal(button(drafts, en.decision.approve), undefined);
});

test('one made in the platform is to read only', async (t) => {
  const root = await screen(t, { id: 'ext-12345678-abc', requestId: null, status: 'draft', decideBy: null, asked: null });
  assert.equal(Boolean(button(root, en.decision.approve)), false);
  assert.ok(root.textContent.includes('was made in Mailchimp'));
});

test('cancel asks first', async (t) => {
  const calls = stubFetch(t, () => ({ ok: true, view: view({ status: 'cancelled', decideBy: null }), csrf_token: 'token-2' }));
  const root = await screen(t, { status: 'scheduled', decideBy: null, cancelUntil: '2027-01-08T07:55:00Z' });
  await press(button(root, en.after.cancel));
  assert.equal(calls.length, 0);
  assert.ok(root.textContent.includes(en.after.confirmCancel));
  await press(button(root, en.after.cancel));
  await waitFor(() => root.querySelector('h1').textContent === en.title.cancelled, { message: 'cancelled' });
  assert.equal(calls[0].url, `/api/newsletters/${ID}/cancel`);
});

test('results never show a zero for a number the platform did not give', async (t) => {
  const root = await screen(t, { status: 'sent', decideBy: null, totals: { delivered: 1800, asOf: '2026-12-26T10:00:00Z' } });
  assert.ok(root.textContent.includes(en.results.delivered));
  assert.ok(!root.textContent.includes(en.results.clicked));
});

test('a removal is approved at its own address and says how many were taken off', async (t) => {
  const calls = stubFetch(t, () => ({ ok: true, removed: 1, notFound: 0, view: { ...REMOVAL, status: 'done', people: [] }, csrf_token: 'token-2' }));
  const root = await screen(t, {}, { timeZone: 'Europe/Oslo' }, RemovalScreen);
  await press(button(root, en.removal.approve));
  await waitFor(() => root.textContent.includes('Mailchimp took 1 person off the list.'), { message: 'done' });
  assert.equal(calls[0].url, `/api/newsletters/${REQUEST}/approve`);
  assert.deepEqual(calls[0].body, { request_id: REQUEST, csrf_token: 'token-1' });
});

const STOPPED = { code: 'stopped', blocks: true, detail: null };

test('stopped on its way out: own words, a link, no approve, no cancel, listed once', async (t) => {
  const root = await screen(t, { status: 'unknown', decideBy: null, problems: [STOPPED], editUrl: 'https://platform.example/c/1' });
  assert.equal(root.querySelector('h1').textContent, en.title.stopped);
  assert.ok(root.textContent.includes('Mailchimp shows who got it.'));
  assert.ok(root.querySelector('a[href="https://platform.example/c/1"]'));
  for (const label of [en.decision.approve, en.after.cancel, en.checkAgain]) assert.equal(Boolean(button(root, label)), false, label);
  assert.equal(root.textContent.includes(en.blockers), false);
  assert.equal(root.textContent.includes('do not approve it again'), false);
});

test('unknown otherwise offers to look again', async (t) => {
  const root = await screen(t, { status: 'unknown', decideBy: null });
  assert.ok(button(root, en.checkAgain));
  assert.ok(root.textContent.includes('We do not know yet whether it was scheduled.'));
});

test('a cancel that could not look at the platform does not claim that nothing will be sent', async (t) => {
  stubFetch(t, () => ({ ok: true, was: 'waiting_for_approval', checked: false, view: view({ status: 'unknown', decideBy: null }), csrf_token: 'token-2' }));
  const root = await screen(t, { status: 'scheduled', decideBy: null, cancelUntil: '2027-01-08T07:55:00Z' });
  await press(button(root, en.after.cancel));
  await press(button(root, en.after.cancel));
  assert.equal(root.querySelector('h1').textContent, en.title.withdrawn);
  assert.ok(root.textContent.includes('Mailchimp did not answer, so it is not certain whether somebody scheduled it there.'));
  assert.equal(root.textContent.includes('Nothing will be sent'), false);
});

test('an approve with no clear answer says that it is looked up and that an email follows', async (t) => {
  stubFetch(t, () => ({ ok: false, code: 'unknown_outcome', csrf_token: 'token-2' }));
  const root = await screen(t, { tickNeeded: false });
  await press(button(root, en.decision.approve));
  assert.ok(root.textContent.includes('We are looking it up, and you get an email if it was not scheduled.'));
});

test('a half saved or contested answer never says that nothing was changed', () => {
  for (const code of ['half_saved', 'unknown_outcome']) assert.equal(/nothing was (changed|scheduled)/i.test(en.errors[code]), false, code);
});

test('a removal that stopped part way never says that nobody was taken off', async (t) => {
  for (const status of ['rejected', 'expired', 'cancelled', 'waiting_for_approval']) {
    const root = await screen(t, { status, removed: 2, notFound: 0, people: [] }, {}, RemovalScreen);
    assert.ok(root.textContent.includes('2 people had already been taken off.'), status);
    assert.equal(root.textContent.includes('Nobody was taken off'), false, status);
  }
  const past = await screen(t, { removed: 1, notFound: 0, decideBy: '2026-12-20T12:00:00Z' }, {}, RemovalScreen);
  assert.ok(past.textContent.includes('This request has closed. 1 person had already been taken off.'));
});

test('a removal error after a partial run keeps the count', async (t) => {
  stubFetch(t, () => ({ ok: false, code: 'expired', view: { ...REMOVAL, status: 'expired', removed: 3, notFound: 0, people: [] }, csrf_token: 'token-2' }));
  const root = await screen(t, {}, {}, RemovalScreen);
  await press(button(root, en.removal.approve));
  assert.ok(root.textContent.includes('This request has closed. 3 people had already been taken off.'));
  assert.equal(root.textContent.includes('Nobody was taken off'), false);
});

test('a done removal counts from the view, and one under way says so', async (t) => {
  const done = await screen(t, { status: 'done', people: [], removed: 0, notFound: 1 }, {}, RemovalScreen);
  assert.ok(done.textContent.includes(en.removal.noneThere));
  const running = await screen(t, { status: 'unknown', removed: 1, notFound: 0 }, {}, RemovalScreen);
  assert.equal(running.querySelector('h1').textContent, en.removal.title.unknown);
  assert.ok(button(running, en.checkAgain));
});

test('somebody else at the same moment: says so, empties the tick and offers a reload', async (t) => {
  stubFetch(t, () => ({ ok: false, code: 'being_changed', csrf_token: 'token-2' }));
  const root = await screen(t);
  await press(root.querySelector('input[type="checkbox"]'));
  await press(button(root, en.decision.approve));
  assert.ok(root.textContent.includes(en.errors.being_changed));
  assert.equal(root.querySelector('input[type="checkbox"]').checked, false);
  assert.ok(button(root, en.reload));
});

test('an open approval keeps local choices while pending, then closes without a reload', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const checks = [];
  let closed = false;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    checks.push([url, init.method ?? 'GET', init.cache]);
    return { ok: true, json: async () => ({ closed }) };
  });
  const root = await screen(t, {}, { approvalId: REQUEST });
  await press(root.querySelector('input[type="checkbox"]'));
  await flush(() => t.mock.timers.tick(15_000));
  assert.deepEqual(checks, [[`/api/newsletters/${REQUEST}/status`, 'GET', 'no-store']]);
  assert.equal(root.querySelector('input[type="checkbox"]').checked, true);

  closed = true;
  await flush(() => window.dispatchEvent(new window.Event('focus')));
  assert.equal(root.querySelector('h1').textContent, en.after.closed);
  assert.equal(root.querySelectorAll('button, #nlp-decide').length, 0);
  assert.ok(root.querySelector(`a[href="/newsletters/${ID}"]`));
  await flush(() => t.mock.timers.tick(30_000));
  assert.equal(checks.length, 2, 'no polling after closure');
});

test('a hidden tab checks on return and a failed check cannot close a waiting newsletter', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let visibility = 'hidden';
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
  t.after(() => { delete document.visibilityState; });
  const fetch = t.mock.method(globalThis, 'fetch', async () => ({ ok: true, json: async () => ({ closed: true }) }));
  fetch.mock.mockImplementationOnce(async () => { throw new Error('offline'); });
  const root = await screen(t);
  await flush(() => t.mock.timers.tick(30_000));
  assert.equal(fetch.mock.callCount(), 0);
  visibility = 'visible';
  await flush(() => document.dispatchEvent(new window.Event('visibilitychange')));
  assert.equal(fetch.mock.callCount(), 1);
  assert.ok(button(root, en.decision.approve));
  await flush(() => t.mock.timers.tick(15_000));
  assert.equal(root.querySelector('h1').textContent, en.after.closed);
});

test('a delayed status check never replaces the result of a local approval', async (t) => {
  const check = Promise.withResolvers();
  const fetch = t.mock.method(globalThis, 'fetch', async (_url, init) => {
    if (init.method !== 'POST') return check.promise;
    return { ok: true, json: async () => ({ ok: true, view: view({ status: 'scheduled', decideBy: null }) }) };
  });
  const root = await screen(t, { tickNeeded: false }, { approvalId: REQUEST });
  await flush(() => window.dispatchEvent(new window.Event('focus')));
  await press(button(root, en.decision.approve));
  assert.equal(fetch.mock.calls[0].arguments[1].signal.aborted, true);
  await flush(() => check.resolve({ ok: true, json: async () => ({ closed: true }) }));
  assert.equal(root.querySelector('h1').textContent, en.title.scheduled);
});

test('a cancelled approval stays closed and keeps the test separate from the list', async (t) => {
  const calls = stubFetch(t, () => ({ ok: false }));
  const saved = { status: 'cancelled', decideBy: null, test: { to: 'reader@example.org', at: '2026-12-21T10:15:00Z', current: true } };
  const root = await screen(t, saved, { approvalId: REQUEST, review: true });
  assert.equal(root.querySelector('h1').textContent, en.after.cancelled);
  assert.match(root.textContent, /Test accepted for reader@example.org, Monday 21 December 2026/);
  assert.equal(root.querySelectorAll('#nlp-decide, a[href="#nlp-decide"]').length, 0);
  for (const label of [en.time.pick, en.time.change, en.decision.approve, en.test.button]) assert.equal(Boolean(button(root, label)), false);
  assert.equal(root.querySelector('header a').getAttribute('href'), `/newsletters/${ID}?review=1`);
  for (const props of [{ canManage: false }, { planAllows: false }]) {
    const locked = await screen(t, saved, { approvalId: REQUEST, ...props });
    assert.equal(locked.textContent.includes(en.after.again), false);
  }
  const fresh = await screen(t, saved, { review: true });
  assert.equal(fresh.querySelector('h1').textContent, en.after.review);
  assert.ok(button(fresh, en.time.pick));
  await press(button(fresh, en.decision.approve));
  assert.ok(fresh.textContent.includes(en.time.missing), 'the previous time is never reused');
  assert.equal(calls.length, 0);
});

test('an old request URL never offers actions on a newer request, including after a refresh', async (t) => {
  const root = await screen(t, {}, { approvalId: ID });
  assert.equal(root.querySelector('h1').textContent, en.after.closed);
  assert.equal(root.querySelectorAll('button').length, 0);
  const edited = await screen(t, { status: 'draft', decideBy: null }, { approvalId: REQUEST });
  assert.equal(edited.querySelector('h1').textContent, en.after.closed);
  assert.equal(edited.querySelectorAll('button').length, 0);
  const calls = stubFetch(t, () => ({ ok: false, code: 'already_decided', view: view({ requestId: ID }) }));
  const current = await screen(t, { tickNeeded: false }, { approvalId: REQUEST });
  await press(button(current, en.decision.approve));
  assert.equal(calls[0].body.request_id, REQUEST);
  assert.equal(current.querySelector('h1').textContent, en.after.closed);
  assert.equal(current.querySelectorAll('button').length, 0);
});

test('plan, audience, sender and literal numbers are clear in a draft review', async (t) => {
  const root = await screen(t, {
    status: 'draft', requestId: null, decideBy: null, sendAt: null,
    problems: [{ code: 'platform_plan', blocks: true }], can: { schedule: false },
    list: { name: '', people: null, audienceUnknown: true },
    facts: [{ kind: 'number', text: '2', context: 'QA revision 2' }],
  });
  assert.match(root.textContent, /Mailchimp plan does not include scheduling/);
  assert.match(root.textContent, /scheduling enabled in MCPEmails/);
  assert.equal(root.textContent.includes(en.decision.jumpApprove), false);
  assert.match(root.textContent, /Audience unknown. Check in Mailchimp/);
  assert.match(root.querySelector('.nlp-facts').textContent, /Number “2” in “QA revision 2”/);
  assert.match(root.querySelector('.nlp-subject').textContent, /Bakery.*A new rye loaf/);
});
