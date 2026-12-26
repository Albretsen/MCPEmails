// The wall display's cover: nothing is fetched until the button is pressed.
// Run with: npm run test:kiosk-health-poll
import { readFileSync } from 'node:fs';
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { installDom, mount, flush } from '../../../scripts/test-dom.mjs';

installDom();
const calls = [];
const router = {
  refresh: () => calls.push('refresh'),
  replace: (url) => calls.push(`replace ${url}`),
};
mock.module('next/navigation', { namedExports: { useRouter: () => router } });
const { KioskReminder } = await import('../../../app/admin/growth/kiosk/KioskReminder.tsx');

const revealing = () => document.cookie.includes('mcpe-kiosk-reveal=1');
const button = () => document.querySelector('button');
const board = () => document.querySelector('main');
const cover = (boardAt) => createElement(
  KioskReminder,
  { message: 'Title\n\nBody', deployment: 'build-1', boardAt },
  boardAt ? createElement('main', { className: 'kiosk-flash is-flash-good' }, boardAt) : null,
);

async function setup(t, { boardAt = null, answer = { deployment: 'build-1' }, path = '/admin/growth/kiosk' } = {}) {
  window.history.replaceState(null, '', path);
  calls.length = 0;
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    calls.push(`fetch ${url}`);
    if (answer instanceof Error) throw answer;
    return { ok: true, json: async () => answer };
  };
  const view = await mount(cover(boardAt));
  t.after(async () => {
    await view.unmount();
    globalThis.fetch = previousFetch;
    document.cookie = 'mcpe-kiosk-reveal=; Path=/admin/growth/kiosk; Max-Age=0';
  });
  return view;
}
const tick = (t, ms) => flush(() => { t.mock.timers.tick(ms); });
const press = () => flush(async () => { button().click(); await new Promise((r) => setImmediate(r)); });

test('covered for 23 hours: no board and not one request', async (t) => {
  await setup(t);
  await tick(t, 23 * 60 * 60_000);
  assert.equal(board(), null);
  assert.equal(document.querySelector('h1').textContent, 'Title');
  assert.deepEqual(calls, []);
});

test('each press loads a new board, shows it for one minute, then drops it', async (t) => {
  const style = document.createElement('style');
  style.textContent = readFileSync(new URL('../../../styles/admin-kiosk.css', import.meta.url), 'utf8');
  document.head.append(style);
  t.after(() => style.remove());
  const view = await setup(t);
  for (const at of ['first', 'second']) {
    calls.length = 0;
    await press();
    assert.deepEqual(calls, ['fetch /api/kiosk/version', 'refresh']);
    assert.equal(revealing(), true);
    assert.equal(button().disabled, true);
    assert.equal(board(), null, 'the previous board must not come back while loading');
    await view.update(cover(at));
    assert.equal(board().textContent, at);
    assert.equal(window.getComputedStyle(board()).animation, 'none');
    await tick(t, 59_999);
    assert.notEqual(board(), null);
    await tick(t, 1);
    assert.equal(board(), null);
    assert.equal(revealing(), false);
  }
});

test('covering goes back to the home view and keeps a bootstrap token', async (t) => {
  await setup(t, { boardAt: 'now', path: '/admin/growth/kiosk?view=money&days=90&k=abc' });
  assert.notEqual(board(), null, 'a reveal survives the reload onto a new build');
  await tick(t, 60_000);
  assert.deepEqual(calls, ['replace /admin/growth/kiosk?k=abc']);
});

test('offline: the cover stays up, says so, and the button works again', async (t) => {
  await setup(t, { answer: new Error('offline') });
  await press();
  assert.deepEqual(calls, ['fetch /api/kiosk/version']);
  assert.match(document.querySelector('[role=alert]').textContent, /Could not load/);
  assert.equal(button().disabled, false);
  assert.equal(revealing(), false);
});

test('a board that never arrives gives up after 30 seconds', async (t) => {
  await setup(t);
  await press();
  await tick(t, 30_000);
  assert.notEqual(document.querySelector('[role=alert]'), null);
  assert.equal(revealing(), false);
});
