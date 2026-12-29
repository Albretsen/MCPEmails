import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installDom, mount, flush } from '../../scripts/test-dom.mjs';
import { APP_STORE_URL, GOOGLE_PLAY_URL, storeCode, storeLabels } from '../../src/lib/store-links.mjs';
import { FULL_LOCALES, SCOPED_LOCALES } from '../../src/i18n/locale-policy.mjs';
import { phoneCopy } from './phone-copy.mjs';

const win = installDom();
const { createElement: h, StrictMode } = await import('react');
const { StoresProvider, StoreLinks } = await import('../marketing/StoreLinks.jsx');
const { PhoneCompanion } = await import('./PhoneCompanion.jsx');

const phone = (placement, props) => h(PhoneCompanion, { placement, ...props });
const links = el => Array.from(el.querySelectorAll('a'), node => node.href);
const click = el => flush(() => el.click());

test('all supported locales have complete phone copy and both link labels', () => {
  for (const locale of [...FULL_LOCALES, ...SCOPED_LOCALES]) {
    assert.deepEqual(Object.keys(phoneCopy[locale]).sort(), Object.keys(phoneCopy.en).sort());
    for (const text of Object.values(phoneCopy[locale])) assert.ok(text.trim());
    assert.equal(storeLabels[locale].length, 2);
  }
});

test('country guard hides the whole surface, without consuming either suggestion', async t => {
  const placements = ['home', 'help', 'review', 'automation', 'notifications', 'approval-setting'];
  const view = await mount(h(StoresProvider, { value: false },
    placements.map(key => phone(key, { key, userId: 'one' }))));
  t.after(view.unmount);
  assert.equal(view.container.childElementCount, 0);
  assert.equal(win.localStorage.length, 0);
});

test('the home disclosure reveals one QR and both manual store links in one click', async t => {
  const view = await mount(phone('home'));
  t.after(view.unmount);
  const { container } = view;
  const toggle = container.querySelector('button');
  assert.equal(toggle.textContent, phoneCopy.en.home);
  assert.equal(toggle.getAttribute('aria-expanded'), 'false');
  assert.deepEqual(links(container), []);
  await click(toggle);
  assert.equal(toggle.getAttribute('aria-expanded'), 'true');
  assert.ok(container.textContent.includes(phoneCopy.en.approvals));
  assert.deepEqual(links(container), [APP_STORE_URL, GOOGLE_PLAY_URL]);
  assert.equal(container.querySelectorAll('img').length, 1);
  assert.equal(container.querySelector('img').getAttribute('src'), storeCode());
  assert.equal(container.querySelectorAll('button').length, 1);
  await click(toggle);
  assert.deepEqual(links(container), []);
});

for (const [ua, touch, store] of [['iPhone', 1, 0], ['Macintosh', 5, 0], ['Android', 1, 1]]) {
  test(ua + ' help and footer only show the matching store', async t => {
    t.mock.property(globalThis, 'navigator', { userAgent: 'Mozilla/5.0 (' + ua + ')', maxTouchPoints: touch });
    const view = await mount(phone('help', { locale: 'nb' }));
    t.after(view.unmount);
    assert.deepEqual(links(view.container), [[APP_STORE_URL, GOOGLE_PLAY_URL][store]]);
    assert.equal(view.container.textContent, storeLabels.nb[store]);
    assert.equal(view.container.querySelectorAll('button, img').length, 0);
    await view.update(h(StoreLinks, { locale: 'nb' }));
    assert.deepEqual(links(view.container), [[APP_STORE_URL, GOOGLE_PLAY_URL][store]]);
    assert.equal(view.container.querySelectorAll('button, img').length, 0);
  });
}

test('each suggestion appears once per account, even across remounts and language changes', async t => {
  const tip = (placement, userId, locale) => h(StrictMode, null, phone(placement, { userId, locale }));
  const view = await mount(tip('review', null));
  t.after(view.unmount);
  const { container, update } = view;
  const shown = async (placement, account, locale) => {
    await update(tip(placement, account, locale));
    return container.childElementCount;
  };
  assert.equal(container.childElementCount, 0);
  assert.equal(await shown('review', 'one'), 1);
  await click(container.querySelector('[aria-controls]'));
  assert.ok(container.textContent.includes(phoneCopy.en.setup));
  await click(container.querySelector('[aria-label]'));
  assert.equal(container.childElementCount, 0);
  assert.equal(await shown('review', 'two'), 1);
  assert.equal(await shown('review', 'one', 'fr'), 0);
  assert.equal(await shown('automation', 'one'), 0);
  assert.equal(await shown('automation', 'two'), 1);
  await click(container.querySelector('[aria-controls]'));
  assert.ok(container.textContent.includes(phoneCopy.en.runs));
  assert.equal(await shown('review', 'two'), 0);
  assert.equal(await shown('automation', 'two'), 0);
  for (const placement of ['notifications', 'approval-setting']) {
    await update(phone(placement, { userId: 'one' }));
    await click(container.querySelector('button'));
    assert.ok(container.textContent.includes(phoneCopy.en.setup));
    assert.deepEqual(links(container), [APP_STORE_URL, GOOGLE_PLAY_URL]);
  }
});

test('dismissing the automation tip also opts out of the review tip, without hiding help', async t => {
  const props = { userId: 'opt-out' };
  const view = await mount(phone('automation', props));
  t.after(view.unmount);
  await click(view.container.querySelector('[aria-label]'));
  await view.update(phone('review', props));
  assert.equal(view.container.childElementCount, 0);
  await view.update(phone('help', props));
  assert.deepEqual(links(view.container), [APP_STORE_URL, GOOGLE_PLAY_URL]);
});

test('a tip below the fold remains eligible until it is visible in an active tab', async t => {
  let intersection;
  win.IntersectionObserver = class {
    constructor(callback) { intersection = ratio => callback([{ isIntersecting: ratio > 0, intersectionRatio: ratio }]); }
    observe() {}
    disconnect() {}
  };
  t.after(() => { delete win.IntersectionObserver; });
  const tip = phone('automation', { userId: 'below' });
  const view = await mount(tip);
  t.after(view.unmount);
  await flush(() => intersection(0.1));
  await view.update(null);
  await view.update(tip);
  assert.equal(view.container.childElementCount, 1);
  Object.defineProperty(document, 'hidden', { configurable: true, value: true });
  t.after(() => { delete document.hidden; });
  await flush(() => intersection(1));
  await view.update(null);
  await view.update(tip);
  assert.equal(view.container.childElementCount, 1);
  await flush(() => intersection(1));
  delete document.hidden;
  await flush(() => document.dispatchEvent(new Event('visibilitychange')));
  await view.update(null);
  await view.update(tip);
  assert.equal(view.container.childElementCount, 0);
});

test('a dismissal in another tab hides the current suggestion', async t => {
  const view = await mount(phone('review', { userId: 'across-tabs' }));
  t.after(view.unmount);
  assert.equal(view.container.childElementCount, 1);
  const key = 'mcpemails.phone-tip.dismissed.across-tabs';
  win.localStorage.setItem(key, 'yes');
  await flush(() => win.dispatchEvent(new win.StorageEvent('storage', { key, newValue: 'yes' })));
  assert.equal(view.container.childElementCount, 0);
});

test('unavailable storage disables tips, leaving permanent settings available', async t => {
  t.mock.method(win.Storage.prototype, 'getItem', () => { throw new Error('disabled'); });
  const view = await mount(phone('review', { userId: 'disabled' }));
  t.after(view.unmount);
  assert.equal(view.container.childElementCount, 0);
  await view.update(phone('notifications'));
  assert.equal(view.container.childElementCount, 1);
});

test('desktop Help and footer each offer one QR on demand and manual store links', async t => {
  for (const el of [phone('help'), h(StoreLinks, { locale: 'en' })]) {
    const { container, unmount } = await mount(el);
    t.after(unmount);
    assert.equal(container.querySelectorAll('img').length, 0);
    const button = container.querySelector('button');
    assert.equal(button.textContent, phoneCopy.en.getApp);
    const box = document.getElementById(button.getAttribute('aria-controls'));
    assert.equal(box.hidden, true);
    await click(button);
    assert.equal(box.hidden, false);
    assert.equal(box.querySelectorAll('img').length, 1);
    assert.deepEqual(links(box), [APP_STORE_URL, GOOGLE_PLAY_URL]);
    await click(button);
    assert.equal(box.hidden, true);
    assert.equal(box.querySelectorAll('img').length, 0);
  }
});

test('each environment uses its own public scan URL', () => {
  for (const [env, origin] of [['production', 'https://mcpemails.com'], ['staging', 'https://staging.mcpemails.com']]) {
    const file = storeCode(env, origin);
    assert.equal(storeCode('', origin), file);
    const svg = readFileSync(new URL('../../public' + file, import.meta.url), 'utf8');
    assert.ok(svg.includes(origin + '/get-app '));
    assert.doesNotMatch(svg, /[?#]|<script|<image/);
  }
});
